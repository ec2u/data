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

import type { Unit } from "@ec2u/data-shared/units/index.js";
import { isString } from "@grafctory/core";
import { intersection, intersects, union } from "@grafctory/core/arrays";
import { split } from "@grafctory/core/strings";
import type { Reference } from "@grafctory/qest/state";
import type { Fragment } from "../../../_2/index.js";


/**
 * The weight of the words two sets of names share in the score of a unit.
 */
const WordsWeight = 0.7;

/**
 * The weight of a website host in common in the score of a unit.
 */
const HostsWeight = 0.15;

/**
 * The weight of a parent unit in common in the score of a unit.
 */
const ParentsWeight = 0.15;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The units a fragment may stand for, each with its match keys.
 */
export type Candidates = ReadonlyMap<Reference, Keys>

/**
 * A unit a fragment may stand for, with the score of how closely its keys resemble those of the fragment.
 */
export type Match = readonly [unit: Reference, score: number]

/**
 * The facts a unit is recognised by when matching fragments.
 */
export type Keys = Readonly<{

	ids: readonly string[]
	hosts: readonly string[]
	words: readonly string[]
	parents: readonly Reference[]

}>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Retrieves the units of a university a fragment may stand for.
 */
export async function candidatesOf(university: Reference): Promise<Candidates> {

	// !!! read from an index of match keys of their own, kept updated from reports, so that matching never scans them

	return new Map();

}

/**
 * Extracts the match keys a fragment states.
 */
export function keysOf(fragment: Fragment<typeof Unit>): Keys {

	return {

		ids: [fragment.identifier].filter(isString),

		hosts: (fragment.homepage ?? []).flatMap(page => URL.canParse(page) ? [new URL(page).hostname] : []),

		words: [
			...Object.values(fragment.prefLabel ?? {}),
			...[fragment.altLabel].filter(isString)
		].flatMap(words),

		parents: fragment.unitOf ?? []

	};


	function words(name: string): readonly string[] {
		return split(name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), /[^\p{L}\p{N}]+/u);
	}

}

/**
 * Ranks candidate units by how closely their keys resemble fragment keys, closest first.
 */
export function rank(keys: Keys, candidates: Candidates): readonly Match[] {

	return [...candidates]
		.map(([unit, candidate]): Match => [unit,
			WordsWeight*similarity(candidate.words, keys.words)
			+HostsWeight*(intersects([candidate.hosts, keys.hosts]) ? 1 : 0)
			+ParentsWeight*(intersects([candidate.parents, keys.parents]) ? 1 : 0)
		])
		.sort(([, x], [, y]) => y-x);

	function similarity(x: readonly string[], y: readonly string[]): number {

		const shared = intersection([x, y]).length;
		const total = union([x, y]).length;

		return total === 0 ? 0 : shared/total;

	}

}
