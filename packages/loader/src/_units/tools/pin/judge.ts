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
import type { Optional } from "@grafctory/core";
import type { Reference } from "@grafctory/qest/state";
import type { Fragment } from "../../../_2/index.js";
import { keysOf, knownOf, rank } from "./index.core.js";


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
 * Asks the model which of the units closest to a fragment it stands for, if any.
 */
export async function judge(university: Reference, fragment: Fragment<typeof Unit>): Promise<Optional<Reference>> {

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
