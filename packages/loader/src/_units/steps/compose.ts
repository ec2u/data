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
 * Composition of units from the takes resolved to them.
 *
 * Every run composes the units of a university afresh from all the takes its pipelines recorded, so that every unit,
 * and every link between units, reflects the same takes: no unit waits on another to be composed first. A unit stands
 * while a take of one of its sources still states something about it, and is retracted once none does, together with
 * all its takes; a take of a curator, such as a translation, completes a unit but never keeps it standing on its own.
 *
 * A run writes only the units whose composed state changed, and commits as a whole: it either brings every unit of the
 * university in line with its takes, or leaves the store as it was. A run that would retract more than a quarter of
 * the stored units of the university fails instead, as a broken source is more likely than so large a withdrawal.
 *
 * Composition calls no model.
 *
 * @module
 */

import { LabelLength } from "@ec2u/data-shared";
import { Unit, units, Units } from "@ec2u/data-shared/units/index.js";
import type { Draft } from "@grafctory/blue/value";
import { isArray, isObject, isScalar, opt, type Optional, type Value } from "@grafctory/core";
import { nonempty } from "@grafctory/core/arrays";
import { by } from "@grafctory/core/order";
import { clip } from "@grafctory/core/strings";
import { createStore, delta, type Delta, retire, settle, type Tally } from "@grafctory/data-store";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { flat, map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { digest } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { type Fragment, Take } from "../_.js";
import { type Basis, group, lookupSources, lookupTakes, merge } from "./_.js";
import { TranslationPipeline } from "./translate.js";


const logger = log(import.meta.url);

/**
 * The smallest fraction of the stored units of a university a composition must account for.
 */
const Survival = 0.75;

/**
 * The pipelines completing the units their sources state, without standing for any unit on their own.
 */
const Curators: readonly Reference[] = [
	TranslationPipeline.id
];


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A unit composed from its takes, with the fingerprint of its composed state.
 */
type Composed = Readonly<{

	id: Reference
	fingerprint: string
	state: Draft<typeof Unit>

}>

/**
 * A unit merged from its takes and named in English, before it is linked to its parent units.
 */
type Candidate = Readonly<{

	unit: Reference
	fragment: Fragment
	label: Readonly<Record<string, string>>
	generated: boolean

}>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Composes the units of a university from the takes its pipelines recorded.
 *
 * @param university The identifier of the university whose units are composed
 *
 * @returns A promise resolving to the counts of units and takes written and removed
 *
 * @throws {@link !RangeError RangeError} If the run would retract more than a quarter of the stored units of
 *     `university`; nothing is committed
 */
export async function compose(university: Reference): Promise<Tally> {

	const sources = await lookupSources(university);

	const [takes, stored] = await Promise.all([
		lookupTakes([...sources, ...Curators]),
		lookupUnits(university)
	]);

	const curated = new Set(Curators);

	const known = new Set(takes.flatMap(({ source, target }) => curated.has(source) ? [] : [target]));
	const backed = new Set(takes.flatMap(({ source, fragment, target }) =>
		curated.has(source) || fragment === undefined ? [] : [target]
	));

	const derived = derive(university, takes.filter(({ target }) => backed.has(target)));
	const composed = new Set(derived.map(({ id }) => id));

	const changed = derived.filter(({ id, fingerprint }) => stored.get(id) !== fingerprint);
	const orphaned = takes.filter(({ target }) => known.has(target) && !backed.has(target));

	return flat<Delta>(items([

		changed.map(({ id, state }) => delta(id, Unit, state)),

		pipe(
			(items([...composed]))
			(retire({ atomic: true, survival: Survival, existing: items([...stored.keys()]) }))
			(map(unit => delta(unit, Unit, null)))
		),

		orphaned.map(({ id }) => delta(id, Take, null))

	]))(settle({ atomic: true }));

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Composes every unit some take still states something about.
 *
 * Parents are stated as the takes of the parent units, and are linked as the units these takes resolve to. A unit
 * named in no English is left out, and so is the link to it from its child units.
 */
function derive(university: Reference, takes: readonly Basis[]): readonly Composed[] {

	const targets = new Map(takes.map(({ id, target }) => [id, target]));

	const candidates = [...group(takes)].flatMap(([unit, backing]) => candidate(unit, backing));
	const composed = new Set(candidates.map(({ unit }) => unit));

	return candidates.map(({ unit, fragment, label, generated }) => {

		const state = {

			...fragment,

			id: unit,

			generated: generated || undefined,

			dataset: units.id,
			university,

			label: Object.fromEntries(Object.entries(label).map(([tag, text]) => [tag, clip(text, LabelLength)])),
			prefLabel: label,

			unitOf: link(unit, fragment.unitOf ?? [], targets, composed) ?? [university]

		};

		const hash = digest(canonical(state));

		return { id: unit, fingerprint: hash, state: { ...state, fingerprint: hash } };

	});

}

/**
 * Merges a unit from its takes.
 *
 * @returns The unit merged from `backing`, or nothing if it is named in no English
 */
function candidate(unit: Reference, backing: readonly Basis[]): readonly Candidate[] {

	const { fragment, generated } = merge(backing);
	const { prefLabel } = fragment;

	if ( prefLabel === undefined || typeof prefLabel === "string" || prefLabel.en === undefined ) {

		logger.warning`left <${unit}> out, as named in no English`;

		return [];

	} else {

		return [{ unit, fragment, label: prefLabel, generated }];

	}

}

/**
 * Links a unit to the units its parent takes resolve to.
 *
 * A parent left out of the composition is dropped, and so is one resolved to the unit itself, as when resolution
 * merged a take into the take of its parent.
 *
 * @returns The distinct parent units of `unit`, or `undefined` if none is left
 */
function link(
	unit: Reference,
	parents: readonly Reference[],
	targets: ReadonlyMap<Reference, Reference>,
	composed: ReadonlySet<Reference>
): Optional<readonly [Reference, ...Reference[]]> {

	const linked = [...new Set(parents.flatMap(parent => opt(targets.get(parent), target =>
		target !== unit && composed.has(target) ? [target] : []
	) ?? []))];

	return linked.length === 0 ? undefined : nonempty(linked);

}


//// Fingerprinting ////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Brings a value to a form whose digest ignores the order of array items, which the store does not keep.
 *
 * Absent members are dropped, as the store keeps none.
 */
function canonical(value: unknown): Value {
	return isArray(value) ? value.map(canonical).sort(by(digest))
		: isObject(value) ? Object.fromEntries(Object.entries(value).flatMap(([key, item]) =>
				item === undefined ? [] : [[key, canonical(item)]]
			))
			: isScalar(value) ? value
				: null;
}


//// Lookups ///////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Reads the fingerprints of the units the store holds for a university.
 */
async function lookupUnits(university: Reference): Promise<ReadonlyMap<Reference, Optional<string>>> {

	return new Map(opt(await service(createStore).lookup({
		entry: units.id,
		shape: Units,
		model: { resources: { id: {}, fingerprint: {}, "?university": [university] } } // !!! DSL
	}), ({ resources = [] }) => resources.map(({ id, fingerprint }) => [id, fingerprint]), []));

}
