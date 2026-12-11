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
 * One handler maintains the whole units dataset, in place of an endpoint and a schedule slot for each pipeline. Each
 * call works through two stages. No two pipelines ever touch the units of a university at the same time, and
 * downstream work is spent only on the units that moved.
 *
 * - **Discovery**: the discovery pipelines run one after the other, so pins never race, and the shared store and model
 *   are never loaded by several executions at once
 * - **Attention**: each pipeline hands on the changes it makes to its reports, and the handler gathers the units they
 *   describe as the units needing attention
 * - **Downstream**: curation, composition and reaping run on those units alone, with no scan of the store to find
 *   what changed
 *
 * Each call runs every discovery pipeline; when calls are made is up to the scheduler. A call starts no pipeline once
 * its budget is spent and cuts off the one running, well within the request time limit. The pipelines not reached and
 * the units not built are left to the next call.
 *
 * Pipelines are expected to be incremental and quick once the store is primed, which may be done from a workstation. A
 * pipeline cut off at the deadline loses nothing it committed and retracts nothing, as its scan never completed. A
 * long-running pipeline, such as a crawler, paces itself across calls from its own progress.
 *
 * The handler stays sound under failure and interruption:
 *
 * - **Isolated pipelines**: a pipeline that fails is logged and skipped, and the others run as planned; the units it
 *   flagged before failing still reach downstream, as each report it committed stands on its own
 * - **Execution records**: an execution is recorded when it starts, links the units whose reports it changes as it
 *   runs, and records its time and status when it ends; a month of executions shows how each pipeline went
 * - **Durable attention**: a unit needs attention while an execution changed one of its reports after its last build,
 *   so a call cut short leaves the units it flagged to the next call instead of losing them
 * - **Single writers**: reports are written by their pipeline alone, executions by discovery and builds by downstream,
 *   so no record is ever written from two sides, and units carry no bookkeeping
 * - **Idempotent stages**: discovery skips unchanged reports and downstream recomputes each unit from the reports
 *   backing it, so a stage repeated after an interruption wastes effort and corrupts nothing
 *
 * @module
 */

import { type Feed, pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { map } from "@grafctory/flow/tasks";
import type { Reference } from "@grafctory/qest/state";
import { log, report } from "@grafctory/tape";
import { cutoff } from "@kxta/flow/cutoff.js";
import type { Change, Execution } from "@kxta/sync/pipeline.js";
import { RNSR, RNSRPipeline } from "./pipes/poitiers/rnrs.js";


/**
 * The time a call spends before starting no further work, well within the request time limit.
 */
const Budget = 45*60*1000; // ms

/**
 * The time executions are kept for, so that a month of daily executions shows how a pipeline went.
 */
const Retention = 30*24*60*60*1000; // ms

/**
 * The discovery pipelines, in the order they run, each keyed by the identifier its executions are recorded under.
 */
const Pipelines: ReadonlyMap<Reference, () => Feed<Change>> = new Map([

	[RNSRPipeline, RNSR]

]);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The outcome of a pipeline execution.
 */
type Status = NonNullable<Execution["status"]>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Runs every discovery pipeline, then builds the units needing attention.
 *
 * @returns A promise settling once the units flagged by this call or left due by earlier ones are built, as far as
 * the deadline allows
 */
export async function Units(): Promise<void> {

	const deadline = AbortSignal.timeout(Budget);

	const flagged = await discover(deadline);
	const leftover = await pending();

	await settle(new Set([...flagged, ...leftover]), deadline);

}


//// Discovery /////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Runs the discovery pipelines one after the other, starting none past the deadline.
 *
 * @returns A promise resolving to the units whose reports the pipelines changed
 */
async function discover(deadline: AbortSignal): Promise<readonly Reference[]> {

	return [...Pipelines].reduce(
		async (flagged, [pipeline, feed]) => [...await flagged, ...await attempt(pipeline, feed, deadline)],
		Promise.resolve<readonly Reference[]>([])
	);

}

/**
 * Runs a discovery pipeline unless the deadline is past.
 */
async function attempt(
	pipeline: Reference, feed: () => Feed<Change>, deadline: AbortSignal
): Promise<readonly Reference[]> {

	if ( deadline.aborted ) {

		logger.info`deferred pipeline <${pipeline}> to the next call`;

		return [];

	} else {

		return drain(pipeline, feed, deadline);

	}

}

/**
 * Runs a discovery pipeline, recording its execution and the changes it makes as it goes.
 *
 * A pipeline that fails yields nothing here: the changes it made before failing are already recorded on its execution,
 * and reach downstream through {@link pending}.
 */
async function drain(
	pipeline: Reference, feed: () => Feed<Change>, deadline: AbortSignal
): Promise<readonly Reference[]> {

	const execution = await started(pipeline);

	try {

		const flagged = await pipe(
			(items(feed()))
			(cutoff(deadline))
			(map(change => recorded(execution, change)))
			(toArray())
		);

		if ( deadline.aborted ) {

			logger.warning`cut off pipeline <${pipeline}> at the deadline`;

			await ended(execution, "timeout");

		} else {

			await ended(execution, "success");

		}

		return flagged;

	} catch ( error ) {

		logger.error`failed pipeline <${pipeline}>: ${report(error)}`;

		await ended(execution, "failure");

		return [];

	}

}


//// Downstream ////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Builds the units needing attention one after the other, starting none past the deadline.
 */
async function settle(units: ReadonlySet<Reference>, deadline: AbortSignal): Promise<void> {

	// cut off ahead of the stages, so that a unit in progress is built whole

	const built = await pipe(
		(items([...units]))
		(cutoff(deadline))
		(map(build))
		(toArray())
	);

	logger.info`built <${built.length}> of <${units.size}> units needing attention`;

}

/**
 * Builds a unit from its reports, recording the build once curation, composition and reaping are done.
 */
async function build(unit: Reference): Promise<Reference> {

	const start = new Date().toISOString();

	await curate(unit);
	await compose(unit);
	await reap(unit);

	await record(unit, start);

	return unit;

}


/**
 * Complements the reports of a unit with reports of its own, each redone only when its own inputs changed.
 */
async function curate(unit: Reference): Promise<void> {

	// !!! extract the pages the reports point to, enrich with translations and classifications, link parents and heads

	logger.debug`curated <${unit}>`;

}

/**
 * Builds the published unit from its reports, each fact taken from the report of highest authority stating it.
 */
async function compose(unit: Reference): Promise<void> {

	// !!! compose the live reports, flag the unit as generated if any fact comes from a model, validate and publish

	logger.debug`composed <${unit}>`;

}

/**
 * Removes a unit no primary or secondary report backs any longer, together with the reports still attached to it.
 */
async function reap(unit: Reference): Promise<void> {

	// !!! remove the unit with its derived reports if no primary or secondary report backs it

	logger.debug`reaped <${unit}>`;

}


//// Executions ////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Records the start of a pipeline execution, before it runs.
 *
 * @returns A promise resolving to the identifier of the execution
 */
async function started(pipeline: Reference): Promise<Reference> {

	// !!! create an execution of the pipeline with its start time, and delete the executions older than Retention

	logger.debug`started pipeline <${pipeline}>`;

	return pipeline;

}

/**
 * Records a change a pipeline execution made to its reports, linking the unit the report describes.
 *
 * @returns A promise resolving to the unit
 */
async function recorded(execution: Reference, { resource, change }: Change): Promise<Reference> {

	// !!! link the unit among the created, updated or deleted ones of the execution

	logger.debug`recorded <${change}> report of <${resource}> on <${execution}>`;

	return resource;

}

/**
 * Records the time a pipeline execution took, with its outcome.
 */
async function ended(execution: Reference, status: Status): Promise<void> {

	// !!! update the execution with its elapsed time and status

	logger.debug`ended <${execution}> as <${status}>`;

}


//// Builds ////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Lists the units left due by earlier calls, linked by an execution started after their last build.
 */
async function pending(): Promise<readonly Reference[]> {

	// !!! read the units linked by executions started after the build of each unit, or with no build at all

	return [];

}

/**
 * Records the build of a unit, stamped with its start, so that a report changed while it ran leaves the unit due.
 */
async function record(unit: Reference, start: string): Promise<void> {

	// !!! store the build of the unit with its start time

	logger.debug`built <${unit}> as of <${start}>`;

}
