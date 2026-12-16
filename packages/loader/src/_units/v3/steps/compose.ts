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
 * A unit needs attention while one of its takes was recorded after it was last composed into it. Composition then
 * either publishes the unit merged from its takes or, once no take states anything about it any longer, removes the
 * unit together with its takes.
 *
 * Composition calls no model, and marks each take as composed only once the unit is published or removed, so an
 * interrupted run leaves the unit due for attention.
 *
 * @module
 */

import { LabelLength } from "@ec2u/data-shared";
import { pipelines, Pipelines } from "@ec2u/data-shared/pipelines/index.js";
import { Unit, units } from "@ec2u/data-shared/units/index.js";
import { reference } from "@grafctory/blue/reference";
import { multiple, resource } from "@grafctory/blue/resource";
import type { State } from "@grafctory/blue/value";
import { opt, type Optional } from "@grafctory/core";
import { by, descending } from "@grafctory/core/order";
import { clip } from "@grafctory/core/strings";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { model } from "@kxta/blue/index.js";
import { Take } from "../_.js";


const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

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


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Composes every unit needing attention from the takes resolved to it.
 *
 * @returns A promise resolving to the identifiers of the units published or removed
 */
export async function compose(): Promise<readonly Reference[]> {

	const universities = await lookupPipelines();
	const takes = await lookupTakes([...universities.keys()]);

	const due = [...new Set(takes.filter(isDue).flatMap(({ target }) => target === undefined ? [] : [target]))];

	return Promise.all(due.map(async unit => {

		const backing = takes.filter(({ target }) => target === unit);

		await (backing.some(({ fragment }) => fragment !== undefined)
				? publish(unit, backing, universities)
				: remove(unit, backing)
		);

		return unit;

	}));

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Publishes a unit merged from its takes, marking them as composed.
 *
 * Completes what no take states: the label, and the university as parent of a unit stated as part of no other. A unit
 * named in no English, or part of no organisation, is left unpublished until a later take completes it.
 */
async function publish(
	unit: Reference,
	backing: readonly Take[],
	universities: ReadonlyMap<Reference, Optional<Reference>>
): Promise<void> {

	const [first] = prioritise(backing);
	const university = opt(first?.source, source => universities.get(source));

	const facts = merge(prioritise(backing));
	const fragment = assemble(facts);

	const { prefLabel } = fragment;
	const parents = fragment.unitOf ?? opt(university, id => [id]);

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

				generated: facts.some(({ generated }) => generated) || undefined,

				dataset: units.id,
				university,

				label: Object.fromEntries(Object.entries(prefLabel).map(([tag, label]) =>
					[tag, clip(label, LabelLength)]
				)),

				prefLabel,
				unitOf: parents

			}
		});

		logger.info`published <${unit}> from <${backing.length}> takes`;

	}

	await mark(backing);

}

/**
 * Removes a unit no take states anything about any longer, together with its takes.
 */
async function remove(unit: Reference, backing: readonly Take[]): Promise<void> {

	const store = service(createStore);

	await store.delete({ entry: unit, shape: Unit });
	await Promise.all(backing.map(({ id }) => store.delete({ entry: id, shape: Take })));

	logger.info`removed <${unit}> with <${backing.length}> takes`;

}

/**
 * Records that takes have been composed into their unit.
 */
async function mark(backing: readonly Take[]): Promise<void> {

	const composed = new Date().toISOString();

	await Promise.all(backing.map(take => service(createStore).update({
		entry: take.id,
		shape: Take,
		state: { ...take, composed }
	})));

}


//// Merging ///////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Orders takes from the one whose facts prevail.
 *
 * Preferred takes come first, and takes of equal preference keep the order they were recorded in.
 */
function prioritise(backing: readonly Take[]): readonly Take[] {

	return backing
		.filter(({ fragment }) => fragment !== undefined)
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
function merge(prioritised: readonly Take[]): readonly Fact[] {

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

function isDue({ recorded, composed }: Take): boolean {
	return composed === undefined || recorded > composed;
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
 * Reads the pipelines feeding the units dataset, with the university each serves.
 */
async function lookupPipelines(): Promise<ReadonlyMap<Reference, Optional<Reference>>> {

	return new Map(opt(await service(createStore).lookup({
		entry: pipelines.id,
		shape: Pipelines,
		model: { resources: { id: {}, university: {}, "?targets": [units.id] } } // !!! DSL
	}), ({ resources = [] }) => resources.map(({ id, university }): readonly [Reference, Optional<Reference>] => [id, university]), []));

}

/**
 * Reads the resolved takes recorded by a set of pipelines.
 */
async function lookupTakes(sources: readonly Reference[]): Promise<readonly Take[]> {

	return sources.length === 0 ? [] : opt(await service(createStore).lookup({
		virtual: true,
		entry: `urn:uuid:${crypto.randomUUID()}`,
		shape: resource({ takes: multiple(reference(Take)) }),
		model: { takes: { ...model(Take), "?source": sources } } // !!! DSL
	}), ({ takes = [] }) => takes.filter(({ target }) => target !== undefined), []);

	// !!! select resolved takes on the store (grafctory/qest#26)
	// !!! select due takes on the store (grafctory/qest#37, grafctory/qest#41)
	// !!! select the takes of due units on the store (grafctory/qest#38), through a backlink from units to takes

}
