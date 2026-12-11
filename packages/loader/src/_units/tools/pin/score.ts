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

import type { Optional } from "@grafctory/core";
import { intersection } from "@grafctory/core/arrays";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { type Entry, type Keys, rank } from "./index.core.js";


/**
 * The least score a unit must reach to match a fragment without judgement.
 */
const MatchThreshold = 0.85;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Matches a fragment on how closely it resembles a unit of its university.
 */
export function score(keys: Keys, entries: readonly Entry[]): Optional<Reference> {

	const [unit, known, score] = rank(keys, entries)
		.find(([, , score]) => score >= MatchThreshold) ?? [];

	if ( unit === undefined ) {

		return undefined;

	} else {

		logger.info`scored <${unit}> for [${keys.words.join(" ")}] at <${score?.toFixed(2)}> on shared words [${
			intersection([known?.words ?? [], keys.words]).join(" ")}]`;

		return unit;

	}

}
