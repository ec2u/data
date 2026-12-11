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
 * A fragment that matches no known unit beyond doubt names a new unit, so a unit may be named twice. Pins are expected
 * to run one at a time for each university, so that two agents never name the same new unit at once.
 *
 * @module
 */

import { getUnitId, type Unit, units, Units } from "@ec2u/data-shared/units/index.js";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import type { Reference } from "@grafctory/qest/state";
import type { Fragment } from "../../../_2/index.js";
import { identify } from "./identify.js";
import { type Entry, getUnitKeys } from "./index.core.js";
import { judge } from "./judge.js";
import { score } from "./score.js";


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

	const stated = await service(createStore).lookup({

		entry: units.id,
		shape: Units,

		model: {
			resources: {
				id: {},
				identifier: {},
				homepage: {},
				prefLabel: {},
				altLabel: {},
				unitOf: {},
				"?university": [university] // !!! DSL
			}
		}

	});

	const candidates = (stated?.resources ?? []).map((unit): Entry => [unit.id, getUnitKeys(unit)]);

	const keys = getUnitKeys(fragment);

	return identify(keys, candidates)
		?? score(keys, candidates)
		?? await judge(keys, candidates)
		?? getUnitId(university, crypto.randomUUID());

}
