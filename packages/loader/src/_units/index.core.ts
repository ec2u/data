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

import { LabelLength } from "@ec2u/data-shared";
import { Unit, units } from "@ec2u/data-shared/units/index.js";
import { opt, type Optional } from "@grafctory/core";
import { unique } from "@grafctory/core/arrays";
import { clip } from "@grafctory/core/strings";
import type { State } from "@grafctory/blue/value";
import { createStore } from "@grafctory/data-store";
import { type Feed, pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import type { Reference } from "@grafctory/qest/state";
import { log, report } from "@grafctory/tape";
import { cutoff } from "@kxta/flow/cutoff.js";
import { Build, type Change, Execution, type Fragment, Pipeline, Report } from "@kxta/sync/pipeline.js";
import { getBuildId, getExecutionId, Pipe } from "../_2/index.js";
import { RNSR, RNSRPipe } from "./pipes/poitiers/rnrs.js";
import { translation, TranslationPipe } from "./curation/translation.js";


/**
 * The time a call spends before starting no further work, well within the request time limit.
 */
const Budget = 45*60*1000; // ms

/**
 * The time executions are kept for, so that a month of daily executions shows how a pipeline went.
 */
const Retention = 30*24*60*60*1000; // ms

/**
 * The discovery pipelines, in the order they run, each with the feed of the changes it makes to its reports.
 */
const Pipelines: readonly (readonly [Pipe, () => Feed<Change>])[] = [

	[RNSRPipe, RNSR]

];

/**
 * The curation pipelines, stating the derived reports complementing the reports of discovery.
 */
const Curators: readonly Pipe[] = [

	TranslationPipe

];

/**
 * The authorities of reports, from the one whose facts prevail.
 */
const Authorities: readonly Authority[] = ["primary", "secondary", "derived"];


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The outcome of a pipeline execution.
 */
type Status = NonNullable<Execution["status"]>

/**
 * The standing of the source a report is taken from.
 */
type Authority = Report["authority"]

/**
 * A report on a unit, as read for building it.
 */
type Statement = {

	readonly pipeline: Pipe
	readonly id: Reference
	readonly authority: Authority
	readonly fragment: Fragment<typeof Unit>

}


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

	return Pipelines.reduce(
		async (flagged, [pipeline, feed]) => [...await flagged, ...await attempt(pipeline, feed, deadline)],
		Promise.resolve<readonly Reference[]>([])
	);

}

/**
 * Runs a discovery pipeline unless the deadline is past.
 */
async function attempt(pipeline: Pipe, feed: () => Feed<Change>, deadline: AbortSignal): Promise<readonly Reference[]> {

	if ( deadline.aborted ) {

		logger.info`deferred pipeline <${pipeline.id}> to the next call`;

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
async function drain(pipeline: Pipe, feed: () => Feed<Change>, deadline: AbortSignal): Promise<readonly Reference[]> {

	const execution = await started(pipeline);

	try {

		const flagged = await pipe(
			(items(feed()))
			(cutoff(deadline))
			(map(change => recorded(execution, change)))
			(toArray())
		);

		if ( deadline.aborted ) {

			logger.warning`cut off pipeline <${pipeline.id}> at the deadline`;

			await ended(execution, "timeout");

		} else {

			await ended(execution, "success");

		}

		return flagged;

	} catch ( error ) {

		logger.error`failed pipeline <${pipeline.id}>: ${report(error)}`;

		await ended(execution, "failure");

		return [];

	}

}


//// Downstream ////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Builds the units needing attention one after the other, starting none past the deadline.
 */
async function settle(units: ReadonlySet<Reference>, deadline: AbortSignal): Promise<void> {

	const store = service(createStore);

	await Promise.all(Curators.map(pipeline => store.insert({ entry: pipeline.id, shape: Pipe, state: pipeline })));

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

	await curate(unit, await statements(unit));

	const stated = await statements(unit);

	await compose(unit, stated);
	await reap(unit, stated);

	await record(unit, start);

	return unit;

}


/**
 * Complements the reports of a unit with derived reports, each redone only when its own inputs changed.
 */
async function curate(unit: Reference, stated: readonly Statement[]): Promise<void> {

	// !!! extract the pages the reports point to, classify, link parents and heads

	const backing = stated.filter(isBacking);

	await translation(unit, backing[0]?.pipeline.university, merge(backing));

	logger.debug`curated <${unit}>`;

}

/**
 * Publishes a unit composed from its reports, each fact taken from the report of highest authority stating it.
 *
 * Language maps are merged at the level of their language tags, so that each text comes from the report of highest
 * authority stating it in that language. Completes what no report states: the label, and the university as parent of
 * a unit stated as part of no other. A unit backed by no primary or secondary report is left to {@link reap}, and one
 * named in no English is left unpublished until curation translates its name.
 */
async function compose(unit: Reference, stated: readonly Statement[]): Promise<void> {

	const [backing] = stated.filter(isBacking);

	if ( backing !== undefined ) {

		const fragment = merge(stated);

		const { university } = backing.pipeline;
		const { prefLabel } = fragment;

		const parents: Optional<State<typeof Unit>["unitOf"]> = fragment.unitOf ?? opt(university, id => [id]);

		if ( prefLabel === undefined || typeof prefLabel === "string" || prefLabel.en === undefined ) {

			logger.warning`left <${unit}> unpublished, as named in no English`;

		} else if ( parents === undefined ) {

			logger.warning`left <${unit}> unpublished, as part of no organisation`;

		} else {

			await service(createStore).insert({
				entry: unit,
				shape: Unit,
				state: {

					...fragment,

					id: unit,

					dataset: units.id,
					university,

					label: Object.fromEntries(Object.entries(prefLabel).map(([tag, label]) =>
						[tag, clip(label, LabelLength)]
					)),

					prefLabel,
					unitOf: parents

				}
			});

			logger.debug`composed <${unit}>`;

		}

	}

}

/**
 * Removes a unit no primary or secondary report backs any longer, together with the derived reports still attached
 * to it.
 */
async function reap(unit: Reference, stated: readonly Statement[]): Promise<void> {

	if ( !stated.some(isBacking) ) {

		const store = service(createStore);

		await Promise.all(stated.map(({ id }) => store.delete({ entry: id, shape: Report })));
		await store.delete({ entry: unit, shape: Unit });

		logger.info`reaped <${unit}>`;

	}

}


/**
 * Reads the reports on a unit stated by every pipeline, from the one whose facts prevail.
 *
 * Reports of equal authority keep the order of the pipelines stating them.
 */
async function statements(unit: Reference): Promise<readonly Statement[]> {

	const store = service(createStore);

	const stated = await Promise.all([...Pipelines.map(([pipeline]) => pipeline), ...Curators].map(async pipeline => {

		const held = await store.lookup({
			entry: pipeline.id,
			shape: Pipeline,
			model: {
				reports: {
					id: {},
					authority: {},
					fragment: {},
					"?resource": [unit] // !!! DSL
				}
			}
		});

		return (held?.reports ?? []).map(({ id, authority, fragment }): Statement => ({
			pipeline,
			id,
			authority,
			fragment: JSON.parse(fragment) // trusted, as stated by the pipelines themselves
		}));

	}));

	return [...stated.flat()].sort((x, y) => Authorities.indexOf(x.authority)-Authorities.indexOf(y.authority));

}

/**
 * Checks whether a report backs the existence of the unit it describes.
 *
 * @returns true if the report is taken from a primary or secondary source; false otherwise
 */
function isBacking({ authority }: Statement): boolean {

	return authority !== "derived";

}

/**
 * Merges the fragments of a list of reports, from the one whose facts prevail.
 *
 * Each member is taken from the first report stating it, except language maps, merged at the level of their language
 * tags, so that each text is taken from the first report stating it in that language.
 */
function merge(stated: readonly Statement[]): Fragment<typeof Unit> {

	return stated.reduceRight<Record<string, unknown>>((merged, { fragment }) => ({
		...merged, ...Object.fromEntries(Object.entries(fragment).map(([key, value]) => {

			const held = merged[key];

			return [key, isLocalised(held) && isLocalised(value) ? { ...held, ...value } : value];

		}))
	}), {});

}

/**
 * Checks whether a fragment value is a language map.
 *
 * @returns true if `value` is a plain object, the only kind of object fragments state; false otherwise
 */
function isLocalised(value: unknown): value is Readonly<Record<string, unknown>> {

	return typeof value === "object" && value !== null && !Array.isArray(value);

}


//// Executions ////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Records the start of a pipeline execution, before it runs.
 *
 * Restates the pipeline, so that its record follows the code, and deletes its executions past the retention period.
 *
 * @returns A promise resolving to the identifier of the execution
 */
async function started(pipeline: Pipe): Promise<Reference> {

	const store = service(createStore);

	const now = Date.now();
	const execution = getExecutionId();

	await store.insert({ entry: pipeline.id, shape: Pipe, state: pipeline });

	const held = await store.lookup({
		entry: pipeline.id,
		shape: Pipeline,
		model: { executions: { id: {}, started: {} } }
	});

	await Promise.all((held?.executions ?? [])
		.filter(({ started }) => Date.parse(started) < now-Retention)
		.map(({ id }) => store.delete({ entry: id, shape: Execution }))
	);

	await store.insert({
		entry: execution,
		shape: Execution,
		state: {
			pipeline: pipeline.id,
			started: new Date(now).toISOString()
		}
	});

	logger.debug`started pipeline <${pipeline.id}> as <${execution}>`;

	return execution;

}

/**
 * Records a change a pipeline execution made to its reports, linking the unit the report describes.
 *
 * @returns A promise resolving to the unit
 */
async function recorded(execution: Reference, { resource, change }: Change): Promise<Reference> {

	const stated = await ledger(execution);

	await service(createStore).insert({
		entry: execution,
		shape: Execution,
		state: {
			...stated,
			[change]: unique([...stated[change] ?? [], resource])
		}
	});

	return resource;

}

/**
 * Records the time a pipeline execution took, with its outcome.
 */
async function ended(execution: Reference, status: Status): Promise<void> {

	const stated = await ledger(execution);

	await service(createStore).insert({
		entry: execution,
		shape: Execution,
		state: {
			...stated,
			elapsed: `PT${((Date.now()-Date.parse(stated.started))/1000).toFixed(3)}S`,
			status
		}
	});

	logger.debug`ended <${execution}> as <${status}>`;

}

/**
 * Reads the record of a pipeline execution, as stated so far.
 *
 * @throws Error If the execution is not recorded
 */
async function ledger(execution: Reference) {

	const stated = await service(createStore).lookup({
		entry: execution,
		shape: Execution,
		model: {
			pipeline: {},
			started: {},
			created: {},
			updated: {},
			deleted: {}
		}
	});

	if ( stated === undefined ) {

		throw new Error(`missing execution <${execution}>`);

	} else {

		return stated;

	}

}


//// Builds ////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Lists the units left due by earlier calls, linked by an execution started after their last build.
 */
async function pending(): Promise<readonly Reference[]> {

	const store = service(createStore);

	const held = await Promise.all(Pipelines.map(([pipeline]) => store.lookup({
		entry: pipeline.id,
		shape: Pipeline,
		model: { executions: { started: {}, created: {}, updated: {}, deleted: {} } }
	})));

	const latest = new Map(held
		.flatMap(stated => stated?.executions ?? [])
		.flatMap(({ started, created = [], updated = [], deleted = [] }) => [...created, ...updated, ...deleted]
			.map((unit): readonly [Reference, number] => [unit, Date.parse(started)])
		)
		.sort(([, x], [, y]) => x-y) // later executions override earlier ones
	);

	const due = await Promise.all([...latest].map(async ([unit, started]) => {

		const build = await store.lookup({ entry: getBuildId(unit), shape: Build, model: { built: {} } });

		return build === undefined || Date.parse(build.built) < started ? [unit] : [];

	}));

	return due.flat();

}

/**
 * Records the build of a unit, stamped with its start, so that a report changed while it ran leaves the unit due.
 */
async function record(unit: Reference, start: string): Promise<void> {

	await service(createStore).insert({
		entry: getBuildId(unit),
		shape: Build,
		state: {
			built: start,
			resource: unit
		}
	});

	logger.debug`built <${unit}> as of <${start}>`;

}
