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
import { string, text } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import type { Optional } from "@grafctory/core";
import type { Tag } from "@grafctory/core/language";
import { markdown, tidy } from "@grafctory/core/strings";
import { service } from "@grafctory/gear";
import { getResource } from "@grafctory/gear/space";
import { CompletionError, createGoogleAI, json, ThinkingLevel } from "@grafctory/llms-google";
import { budget, type Limits } from "@grafctory/llms/usage";
import { log, report } from "@grafctory/tape";


const Budget: Limits = {
	reserve: 1024, // the frame of the answer alone, as the lowest thinking level leaves no reasoning to cover
	density: 3/4, // output tokens a character of source text runs to, as a translation restates what it is given
	ceiling: 32768 // the longest description a unit page states, which no translation of it may be cut short of
};

const Seeds = [0, 1, 2]; // the stable one first, then the resampling a truncated answer is asked for again under


const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The English name and description of a unit.
 */
export type Translation = State<typeof Translation>

function Translation() {
	return resource({

		name: "Translated Unit",
		description: "English translation of the name and description of a unit."

	}, {

		name: optional(text, {
			name: "English Name",
			description: "Name of the unit translated to English, stated only where a source name was given."
		}),

		description: optional(string, {
			name: "English Description",
			description: "Description of the unit translated to English, stated only where one was given."
		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Translates the name and description of a unit to English.
 *
 * @param locale The language the texts are written in
 * @param texts The name and description to translate, either possibly missing
 * @param label The label charging the cost of the model calls to the caller
 *
 * @returns A promise resolving to the English texts, each stated only where the source one was given, or to
 * `undefined` if the model fails to translate them, as logged
 */
export async function translateUnit(locale: Tag, { name, description }: {

	readonly name?: string
	readonly description?: string

}, label: string): Promise<Optional<Translation>> {

	try {

		const translated = await request(Seeds);

		return { ...translated, name: translated.name && tidy(translated.name) || undefined };

	} catch ( error ) {

		logger.error`failed to translate <${name ?? description}>: ${report(error)}`;

		return undefined;

	}


	async function request([seed, ...rest]: readonly number[]): Promise<Translation> {

		const response = await service(createGoogleAI).models.generateContent({

			model: "gemini-3.8-flash",

			contents: markdown`
				- language: ${locale}
				- name: ${name ?? ""}
				- description: ${description ?? ""}
			`,

			config: {

				labels: { pipe: label },

				seed,
				temperature: 0,
				maxOutputTokens: budget(Budget, [name, description]),
				thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }, // the lowest the model accepts

				systemInstruction: await getResource(".sys.md", import.meta.url),

				responseMimeType: "application/json",
				responseJsonSchema: schema(Translation)

			}

		});

		// an answer cut short is asked for again under a fresh seed, as the fixed sampling would make a plain retry
		// repeat it and a weaker model would leave more out, not less

		try {

			return json<Translation>(response);

		} catch ( error ) {

			if ( error instanceof CompletionError && error.kind === "budget" && rest.length > 0 ) {

				return request(rest);

			} else {

				throw error;

			}

		}

	}

}
