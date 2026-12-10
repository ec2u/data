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
import { optional, resource } from "@grafctory/blue/resource";
import { string, text } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { markdown, tidy } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { flat, map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { getResource } from "@grafctory/gear/space";
import { CompletionError, createGoogleAI, json, ThinkingLevel } from "@grafctory/llms-google";
import { validate } from "@grafctory/mime-jsonld";
import { log, report } from "@grafctory/tape";
import { budget, type Limits } from "@grafctory/llms/usage";
import type { Entry } from "../sinks/sync.js";


const logger = log(import.meta.url);

const Budget: Limits = {
	reserve: 1024, // the frame of the answer alone, as the lowest thinking level leaves no reasoning to cover
	density: 3/4, // output tokens a character of source text runs to, as a translation restates what it is given
	ceiling: 8192 // the longest title and description a document states, several times over
};

const Seeds = [0, 1, 2]; // the stable one first, then the resampling a truncated answer is asked for again under


function Reported() {
	return resource({

		name: "Translated Document",
		description: "The English translation of the title and description of a document"

	}, {

		title: optional(text, {
			name: "Title",
			description: "The title of the document translated to English; stated only where a source title was given"
		}),

		description: optional(string, {
			name: "Description",
			description: "The description of the document translated to English; stated only where a source description was given"
		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a document translator.
 *
 * Completes the English title and description of each draft from the ones stated in the local language of
 * `university`, where the draft states no English one; a draft already stating both in English, or stating nothing
 * in the local language to translate, passes through untouched. A draft the model fails on is logged and dropped
 * rather than handed on untranslated, so that it is translated again on the next run.
 *
 * @param university The university the drafts are listed by, supplying the language their local texts are written in
 *
 * @param pipeline The name of the pipe running the task, labelling its model calls so their cost is charged to it
 * @returns A task completing the English texts of a feed of draft entries
 */
export function translate(university: Partner, pipeline: string): Task<Entry, Entry> {

	const ai = service(createGoogleAI);

	const { locale } = university;

	return entries => pipe(
		(items(entries))
		(flat(map(async entry => {

			const { draft: { id, title, description } } = entry;

			const source = {
				title: title.en === undefined ? title[locale] : undefined,
				description: description?.en === undefined ? description?.[locale] : undefined
			};

			return source.title === undefined && source.description === undefined ? [entry] : pipe(
				(items(await generate(id, source)))
				(map(({ title, ...translated }) => ({ ...translated, title: title && tidy(title) || undefined })))
				(validate(Reported))
				(map(translated => immutable({

					...entry,

					draft: {

						...entry.draft,

						title: { ...title, ...(translated.title === undefined ? {} : { en: translated.title }) },

						description: description === undefined ? undefined : {
							...description, ...(translated.description === undefined ? {} : { en: translated.description })
						}

					}

				})))
			);

		})))
	);


	async function generate(id: string, { title, description }: {

		readonly title?: string
		readonly description?: string

	}): Promise<readonly State<typeof Reported>[]> {
		try {

			return [await request(title, description, Seeds)];

		} catch ( error ) {

			logger.error`failed to translate <${id}>: ${report(error)}`;

			return [];

		}
	}

	async function request(
		title: undefined | string, description: undefined | string, [seed, ...rest]: readonly number[]
	): Promise<State<typeof Reported>> {

		const response = await ai.models.generateContent({

			model: "gemini-3.8-flash",

			contents: markdown`
				- language: ${locale}
				- title: ${title ?? ""}
				- description: ${description ?? ""}
			`,

			config: {

				labels: { pipe: pipeline },

				seed,
				temperature: 0,
				maxOutputTokens: budget(Budget, [title, description]),
				thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }, // the lowest the model accepts

				systemInstruction: await getResource(".sys.md", import.meta.url),

				responseMimeType: "application/json",
				responseJsonSchema: schema(Reported)

			}

		});

		// an answer cut short is asked for again under a fresh seed, as the fixed sampling would make a plain retry
		// repeat it and a weaker model would leave more out, not less

		try {

			return json<State<typeof Reported>>(response);

		} catch ( error ) {

			if ( error instanceof CompletionError && error.kind === "budget" && rest.length > 0 ) {

				return request(title, description, rest);

			} else {

				throw error;

			}

		}

	}

}
