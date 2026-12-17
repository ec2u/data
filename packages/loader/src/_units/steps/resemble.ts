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
 * Lexical resemblance of unit takes, for matching takes that state no embedding.
 *
 * Two takes resemble each other by the words of their names, the website hosts and the parent units they share. Hosts
 * and parents only weigh in the score and never identify a unit on their own, as one site may describe several units,
 * such as a laboratory and its teams.
 *
 * @module
 */

import { isObject, isString } from "@grafctory/core";
import { intersection, intersects, union } from "@grafctory/core/arrays";
import { split } from "@grafctory/core/strings";
import type { Reference } from "@grafctory/qest/state";


/**
 * The weight of the words two sets of names share in the resemblance of two takes.
 */
const WordsWeight = 0.7;

/**
 * The weight of a website host in common in the resemblance of two takes.
 */
const HostsWeight = 0.15;

/**
 * The weight of a parent unit in common in the resemblance of two takes.
 */
const ParentsWeight = 0.15;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The facts a take is recognised by when matching takes by resemblance.
 */
export type Keys = Readonly<{

	words: readonly string[]
	hosts: readonly string[]
	parents: readonly Reference[]

}>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Extracts the facts a take is recognised by.
 *
 * @param fragment The facts the take states
 * @param resolve Resolves the take of a parent unit to the unit, if known
 *
 * @returns The words of the names, the website hosts and the parent units `fragment` states
 */
export function keys(fragment: Readonly<Record<string, unknown>>, resolve: (take: Reference) => unknown): Keys {

	return {

		words: [...texts(fragment.prefLabel), ...texts(fragment.altLabel)].flatMap(words),

		hosts: strings(fragment.homepage).flatMap(page => URL.canParse(page) ? [new URL(page).hostname] : []),

		parents: strings(fragment.unitOf).flatMap(take => {
			const parent = resolve(take);
			return isString(parent) ? [parent] : [];
		})

	};


	function texts(value: unknown): readonly string[] {
		return isString(value) ? [value]
			: isObject(value) ? Object.values(value).flatMap(strings)
				: [];
	}

	function strings(value: unknown): readonly string[] {
		return isString(value) ? [value]
			: Array.isArray(value) ? value.filter(isString)
				: [];
	}

	function words(name: string): readonly string[] {
		return split(name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), /[^\p{L}\p{N}]+/u);
	}

}

/**
 * Scores how closely two takes resemble each other.
 *
 * @returns A score in [0, 1], `1` for takes sharing every name word, a website host and a parent unit
 */
export function resemblance(x: Keys, y: Keys): number {

	return WordsWeight*similarity(x.words, y.words)
		+HostsWeight*(intersects([x.hosts, y.hosts]) ? 1 : 0)
		+ParentsWeight*(intersects([x.parents, y.parents]) ? 1 : 0);


	function similarity(x: readonly string[], y: readonly string[]): number {

		const shared = intersection([x, y]).length;
		const total = union([x, y]).length;

		return total === 0 ? 0 : shared/total;

	}

}
