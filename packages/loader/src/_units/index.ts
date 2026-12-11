/*
 * Copyright © 2020-2026 EC2U Alliance
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * Scheduled processing of research units.
 *
 * One handler runs the whole units dataset in place of an endpoint and a schedule slot for each pipeline. A run works
 * through two stages, so that no two pipelines ever touch the units of a university at the same time and downstream
 * work is spent only on the units that moved.
 *
 * - **Discovery**: the discovery pipelines run one after the other, so pins never race and the store and the model,
 *   shared by every pipeline, are never loaded by several runs at once
 * - **Attention**: each pipeline hands on the units whose leads it stated, changed or withdrew, and the handler
 *   gathers them as the set of units needing attention
 * - **Downstream**: curation, composition and reaping run on that set alone, with no scan of the store to find what
 *   changed and no bookkeeping of their own on leads
 *
 * The handler staggers the work itself, rather than leaving it to a schedule slot for each pipeline:
 *
 * - **Frequent calls**: the scheduler calls the handler at short, regular intervals, each call taking up whatever the
 *   previous ones left, so the work of a day is spread over it rather than packed into a few long runs
 * - **Own cadence**: each pipeline states how often it runs, and a call starts only the pipelines due by their cadence
 *   since their last attempt; a failing pipeline waits its cadence like any other, and its failure is alerted
 * - **Deadline**: a call starts no pipeline once its budget is spent and cuts off the one running, well within the
 *   request time limit, leaving the pipelines not reached and the units not settled to the next call
 *
 * Pipelines are expected to be incremental and quick once the store is primed, priming included from a workstation:
 * cut off at the deadline, a pipeline loses nothing it committed and retracts nothing, as its scan never completed. A
 * long-running pipeline, such as a crawler, paces itself across calls from its own progress.
 *
 * The handler stays sound under failure and interruption:
 *
 * - **Isolated pipelines**: a pipeline that fails is logged and skipped, and the others run as planned; the units it
 *   flagged before failing still reach downstream, as each lead it committed stands on its own
 * - **Durable attention**: a lead records when its pipeline last changed it and when downstream last settled its unit,
 *   so a unit needs attention while any of its leads changed since it was settled; a run cut short leaves that record
 *   to the next one rather than losing it with its memory, and units themselves carry no bookkeeping; a withdrawn
 *   lead is only marked as such, and downstream deletes it once its unit is settled
 * - **Execution record**: a pipeline records the start, outcome and tally of its last execution, which settles when it
 *   is next due and tells at a glance how it last went
 * - **Idempotent stages**: discovery skips unchanged leads and downstream recomputes a unit from its leads, so a stage
 *   repeated after an interruption wastes effort and corrupts nothing
 *
 * @module
 */

import { type Feed, pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { map } from "@grafctory/flow/tasks";
import type { Reference } from "@grafctory/qest/state";
import { log, report } from "@grafctory/tape";
import { Router } from "express";
import { cutoff } from "@kxta/flow/cutoff.js";
import { job } from "../_1/sync/jobs.js";
import { RNSR } from "./pipes/poitiers/rnrs.js";


/**
 * The time a call spends before starting no further work, well within the request time limit.
 */
const Budget = 45*60*1000; // ms

/**
 * The discovery pipelines, keyed by the code naming them in the logs, in the order they run.
 */
const Pipelines: Readonly<Record<string, Pipeline>> = {

	"units-poitiers-rnsr": { cadence: 7, feed: RNSR }

};


/**
 * A discovery pipeline, as the handler schedules it.
 */
interface Pipeline {

	/**
	 * The days between two attempts of the pipeline.
	 */
	readonly cadence: number

	/**
	 * The units the pipeline flags for attention as it runs.
	 */
	readonly feed: () => Feed<Reference>

}


const logger = log(import.meta.url);


/**
 * Creates the router serving the scheduled processing of research units.
 *
 * @returns A router running the whole dataset for each call to its root
 */
export function units(): Router {

	return Router().post("/", job(process));

}

/**
 * Runs the discovery pipelines, then settles the units needing attention.
 *
 * @returns A promise settling once every unit flagged by this run or left marked by an earlier one is settled
 */
export async function process(): Promise<void> {

	const deadline = AbortSignal.timeout(Budget);

	const flagged = await discover(deadline);
	const pending = await marked();

	await settle(new Set([...pending, ...flagged]), deadline);

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Runs the due discovery pipelines one after the other, starting none past the deadline.
 *
 * @returns A promise resolving to the units the pipelines flagged for attention
 */
async function discover(deadline: AbortSignal): Promise<ReadonlySet<Reference>> {

	const flagged = await Object.entries(Pipelines).reduce(
		async (done, [code, pipeline]) => [...await done, ...await attempt(code, pipeline, deadline)],
		Promise.resolve<readonly Reference[]>([])
	);

	return new Set(flagged);

}

/**
 * Runs a discovery pipeline if it is due and the deadline is not past.
 */
async function attempt(code: string, pipeline: Pipeline, deadline: AbortSignal): Promise<readonly Reference[]> {

	if ( deadline.aborted ) {

		logger.info`deferred pipeline <${code}> to the next call`;

		return [];

	} else if ( !await due(code, pipeline.cadence) ) {

		return [];

	} else {

		await attempted(code);

		return drain(code, pipeline.feed, deadline);

	}

}

/**
 * Runs a discovery pipeline, marking each unit it flags as it goes.
 *
 * A pipeline that fails is logged and yields nothing here: the units it flagged before failing are already marked,
 * and reach downstream through {@link marked}.
 */
async function drain(
	code: string, pipeline: () => Feed<Reference>, deadline: AbortSignal
): Promise<readonly Reference[]> {

	try {

		const flagged = await pipe(
			(items(pipeline()))
			(cutoff(deadline))
			(map(async (unit: Reference): Promise<Reference> => {

				await mark(unit);

				return unit;

			}))
			(toArray())
		);

		if ( deadline.aborted ) {
			logger.warning`cut off pipeline <${code}> at the deadline`;
		}

		return flagged;

	} catch ( error ) {

		logger.error`failed pipeline <${code}>: ${report(error)}`;

		return [];

	}

}


/**
 * Checks whether a pipeline is due, its cadence elapsed since its last attempt.
 */
async function due(code: string, cadence: number): Promise<boolean> {

	// !!! read the start of the last execution recorded on the pipeline

	return true;

}

/**
 * Records the start of a pipeline execution, before it runs, so a failing pipeline waits its cadence like any other.
 */
async function attempted(code: string): Promise<void> {

	// !!! record the start on the pipeline, completed with outcome and tally once the execution is over

	logger.debug`attempting pipeline <${code}>`;

}


/**
 * Marks a unit as needing attention.
 */
async function mark(unit: Reference): Promise<void> {

	// !!! nothing to persist: the pipeline stamped the change on the lead it stated

	logger.debug`marked <${unit}>`;

}

/**
 * Lists the units left marked by earlier runs.
 */
async function marked(): Promise<readonly Reference[]> {

	// !!! read the units with a lead changed after it was last settled

	return [];

}

/**
 * Settles the units needing attention, starting none past the deadline.
 */
async function settle(units: ReadonlySet<Reference>, deadline: AbortSignal): Promise<void> {

	// !!! curate, compose and reap each unit, then stamp its leads as settled; units left past the deadline stay due

	logger.info`flagged <${units.size}> units for attention`;

}
