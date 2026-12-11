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
import type { Entry, Keys } from "./index.core.js";


const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Matches a fragment on the identifiers shared beyond a single source.
 *
 * Website hosts are no evidence of identity here, as one site may describe several units, such as a laboratory and its
 * teams: they only weigh in the score.
 */
export function identify(keys: Keys, entries: readonly Entry[]): Optional<Reference> {

	const [unit, shared] = entries
		.map(([unit, known]): readonly [Reference, readonly string[]] => [unit, intersection([known.ids, keys.ids])])
		.find(([, shared]) => shared.length > 0) ?? [];

	if ( unit === undefined ) {

		return undefined;

	} else {

		logger.info`identified <${unit}> for [${keys.words.join(" ")}] by shared keys [${shared?.join(", ")}]`;

		return unit;

	}

}
