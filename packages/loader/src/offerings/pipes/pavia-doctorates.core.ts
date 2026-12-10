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

import { pavia } from "@ec2u/data-shared/index.core.js";
import { getConceptId } from "@ec2u/data-shared/taxonomies/index.js";
import { isced2011 } from "@ec2u/data-shared/taxonomies/isced-2011.js";
import { schema } from "@grafctory/blue";
import { multiple, required, resource } from "@grafctory/blue/resource";
import { string, text } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import type { Optional } from "@grafctory/core";
import { isIRI } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { flat, map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { getResource } from "@grafctory/gear/space";
import { CompletionError, createGoogleAI, json } from "@grafctory/llms-google";
import { validate } from "@grafctory/mime-jsonld";
import { log, report } from "@grafctory/tape";
import { budget, type Limits } from "@grafctory/llms/usage";
import type { Lead } from "../sinks/crawl.js";


/**
 * A doctorate as the school index lists it.
 */
export type Listed = {

	readonly name: string
	readonly language: string
	readonly url: string

}


const logger = log(import.meta.url);

const Budget: Limits = {
	reserve: 1024, // the frame of the answer alone, as a regime that will not fit is cut off and resampled, not paid for
	density: 3/4, // output tokens a character of page runs to, against 0.651 at the densest page measured
	ceiling: 32768 // the worst regime and the longest listing together, on the longest index the school serves
};

const Seeds = [0, 1, 2]; // the stable one first, then the resampling a truncated listing is asked for again under


function Reported() {
	return resource({

		name: "Listed Doctorates",
		description: "The doctoral programs a doctoral school index lists"

	}, {

		programs: multiple(resource({

			name: "Listed Doctorate",
			description: "A doctoral program as the index lists it"

		}, {

			name: required(text, {
				name: "Name",
				description: "The name of the doctoral program as the index lists it"
			}),

			language: required(string, {
				name: "Language",
				description: "The ISO 639-1 tag of the language the name is written in, in lowercase"
			}),

			url: required(string, {
				name: "Address",
				description: "The web address of the page describing the doctoral program, as the index links it"
			})

		}))

	});
}


/**
 * Lists by model the doctorates a doctoral school index describes.
 *
 * An index the model fails to read is logged and lists nothing.
 *
 * @param pipeline The name of the pipe running the task, labelling its model calls so their cost is charged to it
 * @returns A task converting a feed of index documents, as plain text, into a feed of the doctorates they list
 */
export function doctorates(pipeline: string): Task<string, Listed> {

	const ai = service(createGoogleAI);

	return documents => pipe(
		(items(documents))
		(flat(map(async document => pipe(
			(items(await list(document)))
			(validate(Reported))
			(flat(map(({ programs = [] }) => programs)))
		))))
	);


	async function list(document: string): Promise<readonly State<typeof Reported>[]> {
		try {

			return [await request(document, Seeds)];

		} catch ( error ) {

			logger.error`failed to list doctorates: ${report(error)}`;

			return [];

		}
	}

	async function request(
		document: string, [seed, ...rest]: readonly number[]
	): Promise<State<typeof Reported>> {

		const response = await ai.models.generateContent({

			model: "gemini-3.8-flash",

			contents: document,

			config: {

				labels: { pipe: pipeline },

				seed,
				temperature: 0,
				maxOutputTokens: budget(Budget, [document]),

				systemInstruction: await getResource(".sys.md", import.meta.url),

				responseMimeType: "application/json",
				responseJsonSchema: schema(Reported)

			}

		});

		// a listing the model reasoned itself out of room for is asked for again under a fresh seed, which is what
		// makes the next attempt reason differently; the listing itself is the same whichever regime returns it

		try {

			return json<State<typeof Reported>>(response);

		} catch ( error ) {

			if ( error instanceof CompletionError && error.kind === "budget" && rest.length > 0 ) {

				return request(document, rest);

			} else {

				throw error;

			}

		}

	}

}

/**
 * Seeds a doctorate the school index lists.
 *
 * The doctorate is keyed by its page address and named `Dottorato in` or `Doctorate in` its listed name, depending on
 * the language the name is written in, falling back to Italian for an unknown language; it is stated at ISCED 2011
 * level 8, awarding the Italian research doctorate degree, facts the page extraction never overrides.
 *
 * @param listed The doctorate as the index lists it
 *
 * @returns The lead of the doctorate, or `undefined` if its address is unusable or its name blank
 */
export function lead({ name, language, url }: Listed): Optional<Lead> {

	const address = url.trim();
	const title = name.trim();
	const locale = language === "en" ? "en" : pavia.locale;

	return isIRI(address, "browsable") && title !== "" ? immutable({

		url: address,

		seed: immutable({

			kind: "program",

			university: pavia,
			key: address,

			name: { [locale]: `${locale === "en" ? "Doctorate in" : "Dottorato in"} ${title}` },
			url: [address],

			educationalLevel: [getConceptId(isced2011, "8")],
			educationalCredentialAwarded: {
				credentialCategory: "Degree",
				name: { [pavia.locale]: "Dottorato di Ricerca" }
			}

		})

	}) : undefined;

}
