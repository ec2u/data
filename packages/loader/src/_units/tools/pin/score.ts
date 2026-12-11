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
import { type Candidates, getUnitKeys, rank } from "./index.core.js";


/**
 * The least score a unit must reach to match a fragment without judgement.
 */
const MatchThreshold = 0.85;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Matches a fragment on how closely it resembles a unit of its university.
 */
export function score(fragment: Fragment<typeof Unit>, candidates: Candidates): Optional<Reference> {

	const [[unit, score] = [undefined, 0]] = rank(getUnitKeys(fragment), candidates);

	return score >= MatchThreshold ? unit : undefined;

}
