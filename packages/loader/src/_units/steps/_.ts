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
 * Takes as the steps after resolution read them: the pipelines feeding the units of a university, their resolved
 * takes, and the unit a set of takes merges into.
 *
 * @module
 */

import { pipelines, Pipelines } from "@ec2u/data-shared/pipelines/index.js";
import { type Unit, units } from "@ec2u/data-shared/units/index.js";
import { reference } from "@grafctory/blue/reference";
import { multiple, resource } from "@grafctory/blue/resource";
import type { State } from "@grafctory/blue/value";
import { opt, type Optional } from "@grafctory/core";
import { by, descending } from "@grafctory/core/order";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import type { Reference } from "@grafctory/qest/state";
import { Take } from "../_.js";


/**
 * A resolved take, reduced to what the steps after resolution read.
 */
export type Basis = Readonly<Pick<Take, "id" | "source" | "recorded" | "preferred" | "generated" | "fragment"> & {

	target: Reference

}>

/**
 * A partial unit, as takes state it.
 */
export type Fragment = Partial<State<typeof Unit>>

/**
 * A unit merged from its takes.
 */
export type Merged = Readonly<{

	/**
	 * The facts the takes state, each taken from the take whose facts prevail.
	 */
	fragment: Fragment

	/**
	 * Whether any fact was taken from a take flagged as generated.
	 */
	generated: boolean

}>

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
 * Merges a unit from its takes, each fact taken from the first take stating it.
 *
 * Preferred takes prevail, and takes of equal preference prevail in the order they were recorded in. Language maps are
 * merged at the level of their language tags, so that each text comes from the first take stating it in that language,
 * and each fact keeps the generated flag of the take it was taken from.
 *
 * @param backing The takes stating facts about the unit
 *
 * @returns The unit merged from `backing`
 */
export function merge(backing: readonly Basis[]): Merged {

	const facts = prioritise(backing).flatMap(take => Object.entries(parse(take.fragment)).flatMap(([key, value]): readonly Fact[] =>
		isLocalised(value)
			? Object.entries(value).map(([tag, text]) => ({ key, tag, value: text, generated: take.generated ?? false }))
			: [{ key, tag: undefined, value, generated: take.generated ?? false }]
	));

	const merged = [...new Map([...facts].reverse().map(fact => [`${fact.key} ${fact.tag ?? ""}`, fact])).values()]; // later entries prevail

	return {
		fragment: assemble(merged),
		generated: merged.some(({ generated }) => generated)
	};

}

/**
 * Groups takes stating facts by the unit they resolve to, leaving out retracted ones.
 *
 * @returns The takes stating facts about each unit
 */
export function group(takes: readonly Basis[]): ReadonlyMap<Reference, readonly Basis[]> {
	return takes
		.filter(({ fragment }) => fragment !== undefined)
		.reduce(
			(backings, take) => backings.set(take.target, [...backings.get(take.target) ?? [], take]),
			new Map<Reference, readonly Basis[]>() // filled by the reduction alone
		);
}

/**
 * Reads the facts a take states.
 *
 * @returns The facts stated in `fragment`, none if the take was retracted
 */
export function parse(fragment: Optional<string>): Readonly<Record<string, unknown>> {
	return opt(fragment, JSON.parse) ?? {}; // trusted, as stated by the pipelines themselves
}


//// Lookups ///////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Reads the pipelines feeding the units dataset of a university.
 */
export async function lookupSources(university: Reference): Promise<readonly Reference[]> {

	return opt(await service(createStore).lookup({
		entry: pipelines.id,
		shape: Pipelines,
		model: { resources: { id: {}, "?targets": [units.id], "?university": [university] } } // !!! DSL
	}), ({ resources = [] }) => resources.map(({ id }) => id), []);

}

/**
 * Reads the resolved takes recorded by a set of pipelines.
 */
export async function lookupTakes(sources: readonly Reference[]): Promise<readonly Basis[]> {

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


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Orders takes from the one whose facts prevail.
 */
function prioritise(backing: readonly Basis[]): readonly Basis[] {

	return [...backing]
		.sort(by(({ recorded }) => recorded))
		.sort(by(({ preferred }) => preferred ?? false, descending));

	// !!! rank takes on the authority of their pipelines, as v1 did with the order of the pipelines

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
 * Checks whether a fragment value is a language map.
 *
 * @returns `true` if `value` is a plain object, the only kind of object fragments state; `false` otherwise
 */
function isLocalised(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
