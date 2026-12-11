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

import { schema } from "@grafctory/blue";
import { optional, resource } from "@grafctory/blue/resource";
import { iri } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import type { Optional } from "@grafctory/core";
import { service } from "@grafctory/gear";
import { getResource } from "@grafctory/gear/space";
import { createGoogleAI, json } from "@grafctory/llms-google";
import type { Reference } from "@grafctory/qest/state";
import { log, report } from "@grafctory/tape";
import { type Entry, type Keys, type Match, rank } from "./index.core.js";



/**
 * The score under which a unit is too unlike a fragment to be judged as a candidate.
 */
const CandidateThreshold = 0.4;

/**
 * The most candidates judgement chooses among.
 */
const ShortlistSize = 5;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

function Verdict() {
	return resource({

		name: "Unit Verdict",
		description: "The known unit a fragment stands for, if any"

	}, {

		unit: optional(iri, {
			name: "Unit",
			description: `
				The identifier of the candidate unit the fragment stands for, copied exactly from the candidates;
				absent where it stands for none of them.
			`
		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Asks the model which of the units closest to a fragment it stands for, if any.
 *
 * A unit the model names outside the shortlist, or a call that fails, matches nothing.
 */
export async function judge(keys: Keys, entries: readonly Entry[]): Promise<Optional<Reference>> {

	const shortlist = rank(keys, entries)
		.filter(([, , score]) => score >= CandidateThreshold)
		.slice(0, ShortlistSize);

	if ( shortlist.length === 0 ) {

		return undefined;

	} else {

		const unit = await ask(shortlist);
		const valid = shortlist.some(([id]) => id === unit) ? unit : undefined;

		logger.info`judged <${valid ?? "none"}> for [${keys.words.join(" ")}] among [${
			shortlist.map(([id, known, score]) => `${id} ${score.toFixed(2)} (${known.words.join(" ")})`).join(", ")}]`;

		return valid;

	}


	async function ask(shortlist: readonly Match[]): Promise<Optional<Reference>> {
		try {

			const response = await service(createGoogleAI).models.generateContent({

				model: "gemini-3.8-flash",

				contents: JSON.stringify({
					fragment: keys,
					candidates: shortlist.map(([unit, known]) => ({ unit, ...known }))
				}),

				config: {

					labels: { pipe: "units-pin" },

					seed: 0,
					temperature: 0,
					maxOutputTokens: 8192,

					systemInstruction: await getResource(".sys.md", import.meta.url),

					responseMimeType: "application/json",
					responseJsonSchema: schema(Verdict)

				}

			});

			return json<State<typeof Verdict>>(response).unit;

		} catch ( error ) {

			logger.error`failed to judge <${shortlist.length}> candidates: ${report(error)}`;

			return undefined;

		}
	}

}
