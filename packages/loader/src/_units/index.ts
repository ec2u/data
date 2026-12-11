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
 * One handler runs the whole units dataset in place of an endpoint and a schedule slot for each pipeline. A call works
 * through two stages, so that no two pipelines ever touch the units of a university at the same time and downstream
 * work is spent only on the units that moved.
 *
 * - **Discovery**: the discovery pipelines run one after the other, so pins never race and the store and the model,
 *   shared by every pipeline, are never loaded by several executions at once
 * - **Attention**: each pipeline hands on the changes it makes to its leads, and the handler gathers the units they
 *   describe as the set of units needing attention
 * - **Downstream**: curation, composition and reaping run on that set alone, with no scan of the store to find what
 *   changed
 *
 * The handler staggers the work itself, rather than leaving it to a schedule slot for each pipeline:
 *
 * - **Frequent calls**: the scheduler calls the handler at short, regular intervals, each call taking up whatever the
 *   previous ones left, so the work of a day is spread over it rather than packed into a few long calls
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
 * - **Execution records**: each execution of a pipeline is recorded as it starts, links the units it changed leads of
 *   as it goes, and is completed with its time and status as it ends; the latest settles when the pipeline is next
 *   due, and a month of them shows how it went
 * - **Durable attention**: a unit needs attention while an execution changed one of its leads after its last build,
 *   so a call cut short leaves what it flagged to the next one rather than losing it with its memory
 * - **Single writers**: leads are written by their pipeline alone, executions by discovery and builds by downstream,
 *   so no record is ever written from two sides and units themselves carry no bookkeeping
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
import type { Change } from "../_2/index.js";
import { RNSR } from "./pipes/poitiers/rnrs.js";


/**
 * The time a call spends before starting no further work, well within the request time limit.
 */
const Budget = 45*60*1000; // ms

/**
 * The time executions are kept for, so that a month of daily executions shows how a pipeline went.
 */
const Retention = 30*24*60*60*1000; // ms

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
	 * The changes the pipeline makes to its leads as it runs.
	 */
	readonly feed: () => Feed<Change>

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
 * @returns A promise settling once the units flagged by this call or left due by earlier ones are settled
 */
export async function process(): Promise<void> {

	const deadline = AbortSignal.timeout(Budget);

	const flagged = await discover(deadline);
	const leftover = await pending();

	await settle(new Set([...leftover, ...flagged]), deadline);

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

		return drain(code, pipeline.feed, deadline);

	}

}

/**
 * Runs a discovery pipeline, recording its execution and the changes it makes as it goes.
 *
 * A pipeline that fails is logged and yields nothing here: the changes it made before failing are already recorded on
 * its execution, and reach downstream through {	link pending}.
 */
async function drain(code: string, pipeline: () => Feed<Change>, deadline: AbortSignal): Promise<readonly Reference[]> {

	const execution = await started(code);

	try {

		const flagged = await pipe(
			(items(pipeline()))
			(cutoff(deadline))
			(map(async (change: Change): Promise<Reference> => {

				await recorded(execution, change);

				return change.resource;

			}))
			(toArray())
		);

		if ( deadline.aborted ) {

			logger.warning`cut off pipeline <${code}> at the deadline`;

			await ended(execution, "timeout");

		} else {

			await ended(execution, "success");

		}

		return flagged;

	} catch ( error ) {

		logger.error`failed pipeline <${code}>: ${report(error)}`;

		await ended(execution, "failure");

		return [];

	}

}


/**
 * Checks whether a pipeline is due, its cadence elapsed since its latest execution started.
 */
async function due(code: string, cadence: number): Promise<boolean> {

	// !!! compare the start of the latest execution of the pipeline with its cadence

	return true;

}

/**
 * Records the start of a pipeline execution, before it runs, so a failing pipeline waits its cadence like any other.
 *
 * 	returns A promise resolving to the identifier of the execution
 */
async function started(code: string): Promise<Reference> {

	// !!! create an execution of the pipeline with its start time, and delete the executions older than Retention

	logger.debug`started pipeline <${code}>`;

	return code;

}

/**
 * Records a change a pipeline execution made to its leads, linking the unit the lead describes.
 */
async function recorded(execution: Reference, change: Change): Promise<void> {

	// !!! link the unit among the created, updated or deleted ones of the execution

	logger.debug`recorded <${change.change}> lead of <${change.resource}> on <${execution}>`;

}

/**
 * Records the time a pipeline execution took, with its status.
 */
async function ended(execution: Reference, status: "success" | "timeout" | "failure"): Promise<void> {

	// !!! update the execution with its elapsed time and status

	logger.debug`ended <${execution}> as <${status}>`;

}


/**
 * Lists the units due for attention, linked by an execution started after their last build.
 *
 * Covers the units flagged by earlier calls and left unsettled, by a deadline or a failure.
 */
async function pending(): Promise<readonly Reference[]> {

	// !!! read the units linked by executions started after the build of each unit, or with no build at all

	return [];

}

/**
 * Settles the units needing attention one after the other, starting none past the deadline.
 */
async function settle(units: ReadonlySet<Reference>, deadline: AbortSignal): Promise<void> {

	// cut off upstream of the stages, so that a unit in progress is settled whole

	const settled = await pipe(
		(items([...units]))
		(cutoff(deadline))
		(map(async (unit: Reference): Promise<Reference> => {

			const start = new Date().toISOString();

			await curate(unit);
			await compose(unit);
			await reap(unit);

			await built(unit, start);

			return unit;

		}))
		(toArray())
	);

	logger.info`settled <${settled.length}> of <${units.size}> units needing attention`;

}


/**
 * Complements the leads of a unit with leads of its own, each redone only when its own inputs changed.
 */
async function curate(unit: Reference): Promise<void> {

	// !!! extract the pages the leads point to, enrich with translations and classifications, link parents and heads

	logger.debug`curated <${unit}>`;

}

/**
 * Builds the published unit from its leads, each fact taken from the lead of highest authority stating it.
 */
async function compose(unit: Reference): Promise<void> {

	// !!! compose the live leads, flag the unit as generated if any fact comes from a model, validate and publish

	logger.debug`composed <${unit}>`;

}

/**
 * Removes a unit no primary or secondary lead backs any longer, together with the leads still attached to it.
 */
async function reap(unit: Reference): Promise<void> {

	// !!! remove the unit with its derived leads if no primary or secondary lead backs it

	logger.debug`reaped <${unit}>`;

}

/**
 * Records the build of a unit, stamped with its start, so that a lead changed while it ran leaves the unit due.
 */
async function built(unit: Reference, start: string): Promise<void> {

	// !!! store the build of the unit with its start time

	logger.debug`built <${unit}> as of <${start}>`;

}
