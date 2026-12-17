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
 * while a take still states something about it, and is retracted once none does, together with its retracted takes.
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
import { pipelines, Pipelines } from "@ec2u/data-shared/pipelines/index.js";
import { Unit, units, Units } from "@ec2u/data-shared/units/index.js";
import { reference } from "@grafctory/blue/reference";
import { multiple, resource } from "@grafctory/blue/resource";
import type { Draft, State } from "@grafctory/blue/value";
import { isArray, isObject, isScalar, opt, type Optional, type Value } from "@grafctory/core";
import { nonempty } from "@grafctory/core/arrays";
import { by, descending } from "@grafctory/core/order";
import { clip } from "@grafctory/core/strings";
import { createStore, delta, type Delta, retire, settle, type Tally } from "@grafctory/data-store";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { flat, map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { digest } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { Take } from "../_.js";


const logger = log(import.meta.url);

/**
 * The smallest fraction of the stored units of a university a composition must account for.
 */
const Survival = 0.75;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A resolved take, reduced to what composition reads.
 */
type Basis = Readonly<Pick<Take, "id" | "source" | "recorded" | "preferred" | "generated" | "fragment"> & {

	target: Reference

}>

/**
 * A partial unit, as a take states it.
 */
type Fragment = Partial<State<typeof Unit>>

/**
 * A single fact a take states: a property value, or one language entry of a localised property value.
 */
type Fact = Readonly<{

	key: string
	tag: Optional<string>
	value: unknown
	generated: boolean

}>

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
	const [takes, stored] = await Promise.all([lookupTakes(sources), lookupUnits(university)]);

	const derived = derive(university, takes);
	const composed = new Set(derived.map(({ id }) => id));

	const changed = derived.filter(({ id, fingerprint }) => stored.get(id) !== fingerprint);
	const orphaned = takes.filter(({ fragment, target }) => fragment === undefined && !composed.has(target));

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

	const backings = takes
		.filter(({ fragment }) => fragment !== undefined)
		.reduce(
			(backings, take) => backings.set(take.target, [...backings.get(take.target) ?? [], take]),
			new Map<Reference, readonly Basis[]>() // filled by the reduction alone
		);

	const candidates = [...backings].flatMap(([unit, backing]) => candidate(unit, backing));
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

	const facts = merge(prioritise(backing));
	const fragment = assemble(facts);

	const { prefLabel } = fragment;

	if ( prefLabel === undefined || typeof prefLabel === "string" || prefLabel.en === undefined ) {

		logger.warning`left <${unit}> out, as named in no English`;

		return [];

	} else {

		return [{ unit, fragment, label: prefLabel, generated: facts.some(({ generated }) => generated) }];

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


//// Merging ///////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Orders takes from the one whose facts prevail.
 *
 * Preferred takes come first, and takes of equal preference keep the order they were recorded in.
 */
function prioritise(backing: readonly Basis[]): readonly Basis[] {

	return [...backing]
		.sort(by(({ recorded }) => recorded))
		.sort(by(({ preferred }) => preferred ?? false, descending));

	// !!! rank takes on the authority of their pipelines, as v1 did with the order of the pipelines

}

/**
 * Merges the facts stated by takes, each taken from the first take stating it.
 *
 * Language maps are merged at the level of their language tags, so that each text comes from the first take stating
 * it in that language, and each fact keeps the generated flag of the take it was taken from.
 */
function merge(prioritised: readonly Basis[]): readonly Fact[] {

	const facts = prioritised.flatMap(take => Object.entries(parse(take.fragment)).flatMap(([key, value]): readonly Fact[] =>
		isLocalised(value)
			? Object.entries(value).map(([tag, text]) => ({ key, tag, value: text, generated: take.generated ?? false }))
			: [{ key, tag: undefined, value, generated: take.generated ?? false }]
	));

	return [...new Map([...facts].reverse().map(fact => [`${fact.key} ${fact.tag ?? ""}`, fact])).values()]; // later entries prevail

}

/**
 * Assembles a fragment from the facts merged into it.
 */
function assemble(facts: readonly Fact[]): Fragment {

	const fragment = facts.reduce<Readonly<Record<string, unknown>>>((fragment, { key, tag, value }) => ({
		...fragment,
		[key]: tag === undefined ? value : { ...localised(fragment[key]), [tag]: value }
	}), {});

	return fragment as Fragment; // ;(cast) trusted, as stated by the pipelines themselves; validated on insertion


	function localised(value: unknown): Readonly<Record<string, unknown>> {
		return isLocalised(value) ? value : {};
	}

}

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

/**
 * Checks whether a fragment value is a language map.
 *
 * @returns `true` if `value` is a plain object, the only kind of object fragments state; `false` otherwise
 */
function isLocalised(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parse(fragment: Optional<string>): Readonly<Record<string, unknown>> {
	return opt(fragment, JSON.parse) ?? {}; // trusted, as stated by the pipelines themselves
}


//// Lookups ///////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Reads the pipelines feeding the units dataset of a university.
 */
async function lookupSources(university: Reference): Promise<readonly Reference[]> {

	return opt(await service(createStore).lookup({
		entry: pipelines.id,
		shape: Pipelines,
		model: { resources: { id: {}, "?targets": [units.id], "?university": [university] } } // !!! DSL
	}), ({ resources = [] }) => resources.map(({ id }) => id), []);

}

/**
 * Reads the resolved takes recorded by a set of pipelines.
 */
async function lookupTakes(sources: readonly Reference[]): Promise<readonly Basis[]> {

	return sources.length === 0 ? [] : opt(await service(createStore).lookup({
		virtual: true,
		entry: `urn:uuid:${crypto.randomUUID()}`,
		shape: resource({ takes: multiple(reference(Take)) }),
		model: {
			takes: {
				id: {},
				source: {},
				recorded: {},
				preferred: {},
				generated: {},
				fragment: {},
				target: {},
				"?source": sources // !!! DSL
			}
		}
	}), ({ takes = [] }) => takes.flatMap(({ target, ...take }) => target === undefined ? [] : [{ ...take, target }]), []);

	// !!! select resolved takes on the store (grafctory/qest#26)

}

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
