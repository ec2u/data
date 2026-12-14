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
 *   are never loaded by several scans at once
 * - **Attention**: each pipeline hands on the changes it makes to its leads, and the handler gathers the units they
 *   describe as the units needing attention
 * - **Downstream**: curation, composition and reaping run on those units alone, with no scan of the store to find
 *   what changed
 *
 * Each call runs every discovery pipeline; when calls are made is up to the scheduler. A call starts no pipeline once
 * its budget is spent and cuts off the one running, well within the request time limit. The pipelines not reached and
 * the units not merged are left to the next call.
 *
 * Pipelines are expected to be incremental and quick once the store is primed, which may be done from a workstation. A
 * pipeline cut off at the deadline loses nothing it committed and retracts nothing, as its scan never completed. A
 * long-running pipeline, such as a crawler, paces itself across calls from its own progress.
 *
 * The handler stays sound under failure and interruption:
 *
 * - **Isolated pipelines**: a pipeline that fails is logged and skipped, and the others run as planned; the units it
 *   flagged before failing still reach downstream, as each lead it committed stands on its own
 * - **Scan records**: a scan is recorded when it starts, links the units whose leads it changes as it
 *   runs, and records its time and status when it ends; a month of scans shows how each pipeline went
 * - **Durable attention**: a unit needs attention while a scan changed one of its leads after its last merge,
 *   so a call cut short leaves the units it flagged to the next call instead of losing them
 * - **Single writers**: leads are written by their pipeline alone, scans by discovery and merges by downstream,
 *   so no record is ever written from two sides, and units carry no bookkeeping
 * - **Idempotent stages**: discovery skips unchanged leads and downstream recomputes each unit from the leads
 *   backing it, so a stage repeated after an interruption wastes effort and corrupts nothing
 *
 * @module
 */

import { base, LabelLength } from "@ec2u/data-shared";
import { Unit, units } from "@ec2u/data-shared/units/index.js";
import { opt, type Optional } from "@grafctory/core";
import { unique } from "@grafctory/core/arrays";
import { resolve } from "@grafctory/core/resource";
import { clip } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import { reference } from "@grafctory/blue/reference";
import { id, multiple, resource } from "@grafctory/blue/resource";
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
import { type Change, type Fragment, Item, Lead, Scan } from "@kxta/sync/item.js";
import { getMergeId, getScanId, Pipe } from "../_2/index.js";
import { RNSR, RNSRPipe } from "./pipes/poitiers/rnrs.js";
import { translation, TranslationPipe } from "./tools/translate/translation.js";


/**
 * The time a call spends before starting no further work, well within the request time limit.
 */
const Budget = 45*60*1000; // ms

/**
 * The time scans are kept for, so that a month of daily scans shows how a pipeline went.
 */
const Retention = 30*24*60*60*1000; // ms

/**
 * The discovery pipelines, in the order they run, each with the feed of the changes it makes to its leads.
 */
const Pipelines: readonly (readonly [Pipe, () => Feed<Change>])[] = [

	[RNSRPipe, RNSR]

];

/**
 * The curation pipelines, stating the derived leads complementing the leads of discovery.
 */
const Curators: readonly Pipe[] = [

	TranslationPipe

];

/**
 * The directory of the unit merges.
 *
 * Names the merges as a whole, so that they can be retrieved together. The directory itself is never stored: merges
 * are private bookkeeping of the loader, and nothing they hold is published.
 */
const merges = immutable({

	id: resolve(base, "/merges/")

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The outcome of a pipeline scan.
 */
type Status = NonNullable<Scan["status"]>

/**
 * A lead on a unit, as read for merging it.
 */
type Statement = {

	readonly pipeline: Pipe
	readonly id: Reference
	readonly authority: boolean
	readonly fragment: Fragment<typeof Unit>

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Runs every discovery pipeline, then merges the units needing attention.
 *
 * @returns A promise settling once the units due for a merge are merged, as far as the deadline allows
 */
export async function Units(): Promise<void> {

	const deadline = AbortSignal.timeout(Budget);

	await discover(deadline);
	await settle(await pending(), deadline);

}


//// Discovery /////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Runs the discovery pipelines one after the other, starting none past the deadline.
 */
async function discover(deadline: AbortSignal): Promise<void> {

	return Pipelines.reduce(
		(previous, [pipeline, feed]) => previous.then(() => attempt(pipeline, feed, deadline)),
		Promise.resolve()
	);

}

/**
 * Runs a discovery pipeline unless the deadline is past.
 */
async function attempt(pipeline: Pipe, feed: () => Feed<Change>, deadline: AbortSignal): Promise<void> {

	if ( deadline.aborted ) {

		logger.info`deferred pipeline <${pipeline.id}> to the next call`;

	} else {

		return drain(pipeline, feed, deadline);

	}

}

/**
 * Runs a discovery pipeline, recording its scan and the changes it makes as it goes.
 *
 * The changes a pipeline made before failing are left on its leads and merges, and reach downstream through
 * {@link pending}.
 */
async function drain(pipeline: Pipe, feed: () => Feed<Change>, deadline: AbortSignal): Promise<void> {

	const scan = await started(pipeline);

	try {

		await pipe(
			(items(feed()))
			(cutoff(deadline))
			(map(change => recorded(scan, change)))
			(toArray())
		);

		if ( deadline.aborted ) {

			logger.warning`cut off pipeline <${pipeline.id}> at the deadline`;

			await ended(scan, "timeout");

		} else {

			await ended(scan, "success");

		}

	} catch ( error ) {

		logger.error`failed pipeline <${pipeline.id}>: ${report(error)}`;

		await ended(scan, "failure");

	}

}


//// Downstream ////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Merges the units needing attention one after the other, starting none past the deadline.
 */
async function settle(units: readonly Reference[], deadline: AbortSignal): Promise<void> {

	const store = service(createStore);

	await Promise.all(Curators.map(pipeline => store.insert({ entry: pipeline.id, shape: Pipe, state: pipeline })));

	// cut off ahead of the stages, so that a unit in progress is merged whole

	const merged = await pipe(
		(items(units))
		(cutoff(deadline))
		(map(refresh))
		(toArray())
	);

	logger.info`merged <${merged.length}> of <${units.length}> units needing attention`;

}

/**
 * Merges a unit from its leads, recording the merge once curation and composition are done, unless reaping removed it.
 */
async function refresh(unit: Reference): Promise<Reference> {

	const start = new Date().toISOString();

	await curate(unit, await statements(unit));

	const stated = await statements(unit);

	await compose(unit, stated);

	if ( !await reap(unit, stated) ) {
		await record(unit, start);
	}

	return unit;

}


/**
 * Complements the leads of a unit with derived leads, each redone only when its own inputs changed.
 */
async function curate(unit: Reference, stated: readonly Statement[]): Promise<void> {

	// !!! extract the pages the leads point to, classify, link parents and heads

	const backing = stated.filter(isBacking);

	await translation(unit, backing[0]?.pipeline.university, merge(backing));

	logger.debug`curated <${unit}>`;

}

/**
 * Publishes a unit composed from its leads, each fact taken from the first lead stating it, authoritative ones first.
 *
 * Language maps are merged at the level of their language tags, so that each text comes from the first lead stating
 * it in that language. Completes what no lead states: the label, and the university as parent of a unit stated as part
 * of no other. A unit backed by no lead outside curation is left to {@link reap}, and one named in no English is left
 * unpublished until curation translates its name.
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
 * Removes a unit no lead outside curation backs any longer, with its remaining leads and its merge record.
 *
 * @returns `true` if `unit` was removed
 */
async function reap(unit: Reference, stated: readonly Statement[]): Promise<boolean> {

	if ( stated.some(isBacking) ) {

		return false;

	} else {

		const store = service(createStore);

		await Promise.all(stated.map(({ id }) => store.delete({ entry: id, shape: Lead })));
		await store.delete({ entry: unit, shape: Unit });
		await store.delete({ entry: getMergeId(unit), shape: Item });

		logger.info`reaped <${unit}>`;

		return true;

	}

}


/**
 * Reads the leads on a unit stated by every pipeline, from the one whose facts prevail.
 *
 * Authoritative leads come first, and leads of equal authority keep the order of the pipelines stating them.
 */
async function statements(unit: Reference): Promise<readonly Statement[]> {

	const store = service(createStore);

	const stated = await Promise.all([...Pipelines.map(([pipeline]) => pipeline), ...Curators].map(async pipeline => {

		const held = await store.lookup({
			entry: pipeline.id,
			shape: Pipe,
			model: {
				leads: {
					id: {},
					authority: {},
					content: {},
					"?resource": [unit] // !!! DSL
				}
			}
		});

		return (held?.leads ?? []).map(({ id, authority, content }): Statement => ({
			pipeline,
			id,
			authority: authority ?? false,
			fragment: JSON.parse(content) // trusted, as stated by the pipelines themselves
		}));

	}));

	return [...stated.flat()].sort((x, y) => Number(y.authority)-Number(x.authority));

}

/**
 * Checks whether a lead backs the existence of the unit it describes.
 *
 * @returns true if the lead is stated by a pipeline other than a curator; false otherwise
 */
function isBacking({ pipeline }: Statement): boolean {

	return !Curators.includes(pipeline);

}

/**
 * Merges the fragments of a list of leads, from the one whose facts prevail.
 *
 * Each member is taken from the first lead stating it, except language maps, merged at the level of their language
 * tags, so that each text is taken from the first lead stating it in that language.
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


//// Scans /////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Records the start of a pipeline scan, before it runs.
 *
 * Restates the pipeline, so that its record follows the code, and deletes its scans past the retention period.
 *
 * @returns A promise resolving to the identifier of the scan
 */
async function started(pipeline: Pipe): Promise<Reference> {

	const store = service(createStore);

	const now = Date.now();
	const scan = getScanId();

	await store.insert({ entry: pipeline.id, shape: Pipe, state: pipeline });

	const held = await store.lookup({
		entry: pipeline.id,
		shape: Pipe,
		model: { scans: { id: {}, started: {} } }
	});

	await Promise.all((held?.scans ?? [])
		.filter(({ started }) => Date.parse(started) < now-Retention)
		.map(({ id }) => store.delete({ entry: id, shape: Scan }))
	);

	await store.insert({
		entry: scan,
		shape: Scan,
		state: {
			scanner: pipeline.id,
			started: new Date(now).toISOString()
		}
	});

	logger.debug`started pipeline <${pipeline.id}> as <${scan}>`;

	return scan;

}

/**
 * Counts a change a pipeline scan made to its leads, flagging the merge of the unit as due if the lead was deleted.
 */
async function recorded(scan: Reference, { resource, change }: Change): Promise<void> {

	const stated = await ledger(scan);

	await service(createStore).insert({
		entry: scan,
		shape: Scan,
		state: {
			...stated,
			[change]: (stated[change] ?? 0)+1
		}
	});

	if ( change === "deleted" ) {
		await flag(resource);
	}

}

/**
 * Records the time a pipeline scan took, with its outcome.
 */
async function ended(scan: Reference, status: Status): Promise<void> {

	const stated = await ledger(scan);

	await service(createStore).insert({
		entry: scan,
		shape: Scan,
		state: {
			...stated,
			elapsed: `PT${((Date.now()-Date.parse(stated.started))/1000).toFixed(3)}S`,
			status
		}
	});

	logger.debug`ended <${scan}> as <${status}>`;

}

/**
 * Reads the record of a pipeline scan, as stated so far.
 *
 * @throws Error If the scan is not recorded
 */
async function ledger(scan: Reference) {

	const stated = await service(createStore).lookup({
		entry: scan,
		shape: Scan,
		model: {
			scanner: {},
			started: {},
			created: {},
			updated: {},
			deleted: {}
		}
	});

	if ( stated === undefined ) {

		throw new Error(`missing scan <${scan}>`);

	} else {

		return stated;

	}

}


//// Merges ////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The shape of the {@link merges | merge directory}, holding the merge of every unit.
 *
 * No link from the directory to its merges is stored, so the merges can only be read through a virtual lookup.
 */
function Merges() {
	return resource({

		name: "Unit Merges",
		description: "Last merges of the leads describing each unit into its published description."

	}, {

		id: id(),

		resources: multiple(reference(Item))

	});
}

/**
 * Lists the units due for a merge: those with a discovery lead stated after the start of their last merge, or never
 * merged, and those whose merge is flagged as due.
 */
async function pending(): Promise<readonly Reference[]> {

	const store = service(createStore);

	const held = await Promise.all(Pipelines.map(([pipeline]) => store.lookup({
		entry: pipeline.id,
		shape: Pipe,
		model: { leads: { resource: {}, stated: {} } }
	})));

	const kept = await store.lookup({
		virtual: true, // merges are listed by no stored directory
		entry: merges.id,
		shape: Merges,
		model: { resources: { resource: {}, merged: {}, due: {} } }
	});

	const last = new Map((kept?.resources ?? []).map(({ resource, merged }) => [resource, Date.parse(merged)]));

	const stale = held
		.flatMap(stated => stated?.leads ?? [])
		.filter(({ resource, stated }) => Date.parse(stated) > (last.get(resource) ?? -Infinity))
		.map(({ resource }) => resource);

	const flagged = (kept?.resources ?? [])
		.filter(({ due }) => due === true)
		.map(({ resource }) => resource);

	return unique([...stale, ...flagged]);

}

/**
 * Flags the merge of a unit as due, if the unit was ever merged.
 *
 * A unit never merged is left alone: if any of its leads remain, they leave it due by themselves.
 */
async function flag(unit: Reference): Promise<void> {

	const store = service(createStore);

	const last = await store.lookup({ entry: getMergeId(unit), shape: Item, model: { merged: {}, resource: {} } });

	if ( last !== undefined ) {
		await store.insert({ entry: getMergeId(unit), shape: Item, state: { ...last, due: true } });
	}

}

/**
 * Records the merge of a unit, stamped with its start, so that a lead stated while it ran leaves the unit due.
 *
 * Clears the flag set by a lead deleted since the last merge.
 */
async function record(unit: Reference, start: string): Promise<void> {

	await service(createStore).insert({
		entry: getMergeId(unit),
		shape: Item,
		state: {
			merged: start,
			resource: unit
		}
	});

	logger.debug`merged <${unit}> as of <${start}>`;

}
