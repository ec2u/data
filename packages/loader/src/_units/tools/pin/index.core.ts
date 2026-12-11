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
import { split, tidy } from "@grafctory/core/strings";
import type { Reference } from "@grafctory/qest/state";
import type { Fragment } from "../../../_2/index.js";


/**
 * The facts a unit is recognised by when matching fragments.
 */
export type Keys = Readonly<{

	identifier: readonly string[]
	host: readonly string[]
	name: readonly string[]
	parent: readonly Reference[]

}>

/**
 * The match keys of a known unit.
 */
export type Known = Readonly<Keys & { unit: Reference }>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Retrieves the match keys of the units of a university.
 */
export async function knownOf(university: Reference): Promise<readonly Known[]> {

	// !!! read from an index of their own, kept updated from reports, so that matching never scans them

	return [];

}

/**
 * Ranks units by how closely their keys resemble fragment keys, closest first.
 */
export function rank(probe: Keys, known: readonly Known[]): readonly Readonly<{ keys: Known, score: number }>[] {

	return [...known]
		.map(keys => ({
			keys,
			score: 0.7*similarity(keys.name, probe.name)
				+0.15*(intersects([keys.host, probe.host]) ? 1 : 0)
				+0.15*(intersects([keys.parent, probe.parent]) ? 1 : 0)
		}))
		.sort((x, y) => y.score-x.score);

	function similarity(x: readonly string[], y: readonly string[]): number {

		const tokens = [x, y].map(names => names.flatMap(name => split(name)));

		const shared = intersection(tokens).length;
		const total = union(tokens).length;

		return total === 0 ? 0 : shared/total;

	}

}

/**
 * Extracts the match keys a fragment states.
 */
export function keysOf(fragment: Fragment<typeof Unit>): Keys {

	return {

		identifier: [fragment.identifier].filter(isString),

		host: (fragment.homepage ?? []).flatMap(page => URL.canParse(page) ? [new URL(page).hostname] : []),

		name: [
			...Object.values(fragment.prefLabel ?? {}),
			...[fragment.altLabel].filter(isString)
		].map(normalise),

		parent: fragment.unitOf ?? []

	};


	function normalise(name: string): string {
		return tidy(name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, " "));
	}

}
