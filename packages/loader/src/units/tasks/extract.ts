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

import type { Partner } from "@ec2u/data-shared/index.core.js";
import { schema } from "@grafctory/blue";
import { optional, required, resource } from "@grafctory/blue/resource";
import { string, text } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { tidy } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { flat, map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { getResource } from "@grafctory/gear/space";
import { CompletionError, createGoogleAI, json } from "@grafctory/llms-google";
import { digest } from "@grafctory/mime-json";
import { validate } from "@grafctory/mime-jsonld";
import { log, report } from "@grafctory/tape";
import { budget, type Limits } from "@grafctory/llms/usage";
import type { Page } from "../sinks/crawl.js";
import type { Entry } from "../sinks/sync.js";


const logger = log(import.meta.url);

const LanguagePattern = /^[a-z]{2}$/;

const Budget: Limits = {
	reserve: 1024, // the frame of the answer alone, as a regime that will not fit is cut off and resampled, not paid for
	density: 3/4, // output tokens a character of page runs to, against 0.651 at the densest page measured
	ceiling: 32768 // the worst regime and the longest answer together, on the longest page the sources serve
};

const Seeds = [0, 1, 2]; // the stable one first, then the resampling a truncated answer is asked for again under


export type Reported = State<typeof Reported>;

export function Reported() {
	return resource({

		name: "Extracted Unit",
		description: "An academic unit as the page describing it states it, in the language of the page"

	}, {

		name: required(text, {
			name: "Name",
			description: "The official name of the unit"
		}),

		acronym: optional(text, {
			name: "Acronym",
			description: "The acronym of the unit, verbatim as the page defines it, stated only where it leaves no doubt"
		}),

		description: required(string, {
			name: "Description",
			description: `
				The full description of the unit as the page includes it, in markdown format, carrying over neither the
				H1 heading stating its name nor any account of ongoing or upcoming events.
			`
		}),

		language: required(string, {
			name: "Language",
			description: "The ISO 639-1 tag of the language the page is written in, in lowercase"
		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a unit extractor.
 *
 * Drafts the unit each page describes, keyed by the page address and linking it as the homepage, with the official
 * name, the acronym where the page defines one, and the description, all in the language the page is written in,
 * falling back to the local language of `university` where the page language can't be told. The draft is recorded with
 * the fingerprint of the page content, so it is extracted again only once the page changes. A page the model fails on
 * is logged and dropped rather than drafted incomplete, so that it is extracted again on the next run.
 *
 * @param university The university the pages are listed by, supplying the fallback language of their content
 *
 * @param pipeline The name of the pipe running the task, labelling its model calls so their cost is charged to it
 * @returns A task converting a feed of unit pages into a feed of draft entries
 */
export function extract(university: Partner, pipeline: string): Task<Page, Entry> {

	const ai = service(createGoogleAI);

	return pages => pipe(
		(items(pages))
		(flat(map(async page => pipe(
			(items(await generate(page.url, page.document)))
			(map(({ name, acronym, ...reported }) => ({
				...reported,
				name: tidy(name),
				acronym: acronym && tidy(acronym) || undefined
			})))
			(validate(Reported))
			(map(reported => drafted(university, page, reported)))
		))))
	);


	async function generate(id: string, document: string): Promise<readonly Reported[]> {
		try {

			return [await request(document, Seeds)];

		} catch ( error ) {

			logger.error`failed to extract <${id}>: ${report(error)}`;

			return [];

		}
	}

	async function request(
		document: string, [seed, ...rest]: readonly number[]
	): Promise<Reported> {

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

		// an answer the model reasoned itself out of room for is asked for again under a fresh seed, which is what
		// makes the next attempt reason differently; the answer itself is the same whichever regime returns it

		try {

			return json<Reported>(response);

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
 * Drafts the unit a page describes from the facts a model extracted from it.
 *
 * @param university The university the page is listed by, supplying the fallback language of its content
 * @param page The page describing the unit
 * @param reported The facts extracted from the page, with name and acronym already tidied
 *
 * @returns The draft entry of the unit, recorded with the fingerprint of the page content and stating no definition
 *     where the extracted description is blank
 */
export function drafted(university: Partner, { url, document }: Page, {
	name, acronym, description, language
}: Reported): Entry {

	const tag = LanguagePattern.test(language) ? language : university.locale;

	return immutable({

		hash: digest(document),

		draft: {

			id: url,

			prefLabel: { [tag]: name },
			altLabel: acronym,
			...(description.trim() ? { definition: { [tag]: description } } : {}),

			homepage: [url],
			mbox: [],

			unitOf: [],
			institutes: [],

			heads: []

		}

	});

}
