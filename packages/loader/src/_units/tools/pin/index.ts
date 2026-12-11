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
 * Identification of units from the facts sources state about them.
 *
 * A discovery agent meeting a unit none of its own keys names yet pins it to an identifier, either of a unit already
 * known or of a new one. It pins each unit once: every later scan finds the unit again through the agent's own key.
 *
 * A fragment that matches no known unit beyond doubt names a new unit. A unit may thus be named twice, as it may also
 * be when two agents meet it at the same time; a later merge settles such duplicates.
 *
 * @module
 */

import { getUnitId, type Unit } from "@ec2u/data-shared/units/index.js";
import { isString, type Optional } from "@grafctory/core";
import { intersection, union } from "@grafctory/core/arrays";
import { split, tidy } from "@grafctory/core/strings";
import type { Reference } from "@grafctory/qest/state";
import type { Fragment } from "../../../_2/index.js";


// !!! record how each binding was made, so that bindings by score or judgement can be reviewed apart
// !!! pin one fragment at a time per university if duplicates from concurrent agents prove frequent


/**
 * The least score a unit must reach to match a fragment without judgement.
 */
const MatchThreshold = 0.85;

/**
 * The score under which a unit is too unlike a fragment to be judged as a candidate.
 */
const CandidateThreshold = 0.4;

/**
 * The most candidates judgement chooses among.
 */
const ShortlistSize = 5;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The facts a unit is recognised by when matching fragments.
 */
type Keys = Readonly<{

	identifier: readonly string[]
	host: readonly string[]
	name: readonly string[]
	parent: readonly Reference[]

}>

/**
 * The match keys of a known unit.
 */
type Known = Readonly<Keys & { unit: Reference }>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Identifies a unit described by a fragment.
 *
 * Matches the fragment against the units the university already holds, and names a new unit where none matches.
 *
 * @param university The identifier of the university the unit belongs to
 * @param fragment The facts a source states about the unit
 *
 * @returns A promise resolving to the identifier of the matching unit, or of a new unit where none matches
 */
export async function pinUnitId(university: Reference, fragment: Fragment<typeof Unit>): Promise<Reference> {

	return await identify(university, fragment)
		?? await score(university, fragment)
		?? await judge(university, fragment)
		?? getUnitId(university, crypto.randomUUID());

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Matches fragment keys on the identifiers and website hosts shared beyond a single source.
 */
async function identify(university: Reference, fragment: Fragment<typeof Unit>): Promise<Optional<Reference>> {

	const probe = keysOf(fragment);
	const known = await knownOf(university);

	const hit = known.find(keys => overlaps(keys.identifier, probe.identifier) || overlaps(keys.host, probe.host));

	return hit?.unit;

}

/**
 * Matches fragment keys on how closely they resemble the keys of a unit.
 */
async function score(university: Reference, fragment: Fragment<typeof Unit>): Promise<Optional<Reference>> {

	const probe = keysOf(fragment);
	const known = await knownOf(university);

	const [best] = rank(probe, known);

	return best && best.score >= MatchThreshold ? best.keys.unit : undefined;

}

/**
 * Asks the model which of the units closest to a fragment it stands for, if any.
 */
async function judge(university: Reference, fragment: Fragment<typeof Unit>): Promise<Optional<Reference>> {

	const probe = keysOf(fragment);
	const known = await knownOf(university);

	const shortlist = rank(probe, known)
		.filter(({ score }) => score >= CandidateThreshold)
		.slice(0, ShortlistSize);

	// !!! ask the model which of the shortlisted units the fragment stands for, if any, with an explicit output cap
	//  and against the extraction allowance; keep each answer against a digest of the fragment and of the shortlist,
	//  so that an unchanged question is never asked twice

	return shortlist.length > 0 ? undefined : undefined; // !!! model answer

}


/**
 * Retrieves the match keys of the units of a university.
 */
async function knownOf(university: Reference): Promise<readonly Known[]> {

	// !!! read from an index of their own, kept updated from reports, so that matching never scans them

	return [];

}

/**
 * Ranks units by how closely their keys resemble fragment keys, closest first.
 */
function rank(probe: Keys, known: readonly Known[]): readonly Readonly<{ keys: Known, score: number }>[] {

	return [...known]
		.map(keys => ({
			keys,
			score: 0.7*similarity(keys.name, probe.name)
				+0.15*(overlaps(keys.host, probe.host) ? 1 : 0)
				+0.15*(overlaps(keys.parent, probe.parent) ? 1 : 0)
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
function keysOf(fragment: Fragment<typeof Unit>): Keys {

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



////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

function overlaps(x: readonly string[], y: readonly string[]): boolean {
	return intersection([x, y]).length > 0;
}
