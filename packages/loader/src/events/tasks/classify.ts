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

import { events } from "@ec2u/data-shared/taxonomies/events.js";
import { schema } from "@grafctory/blue";
import { multiple, resource } from "@grafctory/blue/resource";
import { iri } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { markdown } from "@grafctory/core/strings";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { flat, map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { getResource } from "@grafctory/gear/space";
import { createGoogleAI, FinishReason, json } from "@grafctory/llms-google";
import { validate } from "@grafctory/mime-jsonld";
import type { Reference } from "@grafctory/qest/state";
import { log, report } from "@grafctory/tape";
import { getConceptEntries } from "../../taxonomies/index.core.js";
import { browseConcepts } from "../../taxonomies/tools/browseConcepts.js";
import { searchConcepts } from "../../taxonomies/tools/searchConcepts.js";
import { Extracted } from "./extract.js";


const logger = log(import.meta.url);

const tools = [
	searchConcepts(events),
	browseConcepts(events)
];


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Classified() {
	return resource(Extracted, {

		name: "Classified Event",
		description: "An extracted event with the vocabulary concepts the model tagged it with"

	}, {

		keywords: multiple(iri, {
			name: "Concepts",
			description: "The concepts of the event vocabulary the event is tagged with"
		})

	});
}

function Reported() {
	return resource({

		name: "Event Concepts",
		description: "The concepts of the event vocabulary a single event is tagged with"

	}, {

		keywords: multiple(iri, {
			name: "Concepts",
			description: `
				The identifiers of the concepts from <${events.id}> the event is tagged with, drawn from any combination
				of the subject, format and audience branches, empty where none applies; only identifiers read from a
				tool response, copied exactly.
			`
		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function classify(pipeline: string): Task<State<typeof Extracted>, State<typeof Classified>> {

	const ai = service(createGoogleAI);

	// a payload not fit for publication carries nothing to classify and passes through untagged; a publishable one
	// the model fails on is dropped rather than published untagged, so its page is read again on the next run

	return extracteds => pipe(
		(items(extracteds))
		(flat(map(async extracted => extracted.publishable
			? pipe(
				(items(await tag(extracted)))
				(validate(Reported))
				(map(async ({ keywords }) => ({

					keywords: await known(keywords),

					...extracted

				})))
			)
			: items([{

				keywords: [],

				...extracted

			}])
		)))
	);


	async function tag({
		url,
		title,
		description
	}: State<typeof Extracted>): Promise<readonly State<typeof Reported>[]> {
		try {

			return [await generate()];

		} catch ( error ) {

			logger.error`failed to classify <${url}>: ${report(error)}`;

			return [];

		}


		async function generate(): Promise<State<typeof Reported>> {

			const response = await ai.models.generateContent({

				model: "gemini-3.8-flash",

				contents: markdown`
				title: ${title ?? ""}
				description: ${description ?? ""}
			`,

				config: {

					labels: { pipe: pipeline },

					seed: 0,
					temperature: 0,
					maxOutputTokens: 8192,

					systemInstruction: await getResource(".sys.md", import.meta.url),

					tools,

					automaticFunctionCalling: {
						maximumRemoteCalls: 15 // half as much headroom again over the ten turns the longest classification took
					},

					responseMimeType: "application/json",
					responseJsonSchema: schema(Reported)

				}

			});

			// a turn that reasoned itself out of room carries no usable answer, and reports as malformed JSON unless
			// the finish reason is read before the payload

			if ( response.candidates?.[0]?.finishReason === FinishReason.MAX_TOKENS ) {

				throw new Error("truncated answer");

			} else {

				return json<State<typeof Reported>>(response);

			}

		}

	}

	async function known(ids: readonly Reference[] = []): Promise<readonly Reference[]> {

		const concepts = new Set((await getConceptEntries(events, ids)).map(({ id }) => id));
		const tops = new Set((await getConceptEntries(events)).map(({ id }) => id));

		const stated = ids.filter(id => {

			if ( concepts.has(id) ) {

				return true;

			} else {

				logger.warning`unknown concept <${id}> for taxonomy <${events.id}>`;

				return false;

			}

		});

		// a top concept says nothing about an event on its own, and a concept standing above another stated concept
		// adds nothing a filter on the narrower one wouldn't find, so each chain is cut to its most specific member;
		// concept identifiers are slash-separated paths along the hierarchy, so standing above is a prefix test

		return stated.filter(id => !tops.has(id) && !stated.some(other => other.startsWith(`${id}/`)));

	}

}
