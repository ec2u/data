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

import { isStaleEvent } from "@ec2u/data-shared/events/index.js";
import { getDate } from "@kxta/core/temporal.js";
import { schema } from "@grafctory/blue";
import { boolean } from "@grafctory/blue/boolean";
import { optional, required, resource } from "@grafctory/blue/resource";
import { date, string, tag, time, url } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { type Markdown, markdown } from "@grafctory/core/strings";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { filter, flat, map, when } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { getResource } from "@grafctory/gear/space";
import { createGoogleAI, FinishReason, type GenerateContentResponse, json } from "@grafctory/llms-google";
import { digest } from "@grafctory/mime-json";
import { validate } from "@grafctory/mime-jsonld";
import { log } from "@grafctory/tape";
import { budget, type Limits } from "../../_/llms/budget.js";


const logger = log(import.meta.url);

const models = [ // tried in order: a page the light model loops on is retried with the larger one
	"gemini-3.5-flash-lite",
	"gemini-3.8-flash"
];

const Budget: Limits = {
	reserve: 1024, // the frame of the answer, as the light model the chain opens on does not reason at all
	density: 3/4, // output tokens a character of page runs to, against 0.651 at the densest page measured
	ceiling: 32768 // the longest answer a page yields, well above the 4,096 the light model was cut off at
};


/**
 * A source document together with the address the scan listed it under.
 *
 * The address names the event the document states, so it travels with the document rather than being read back from
 * it: what a page says about its own address (a `base` element, a canonical link) is data, not identity.
 */
export type Retrieved = {

	readonly url: string

	readonly document: Markdown

}


export function Extracted() {
	return resource(Reported, {

		name: "Extracted Event",
		description: "A reported event with the publication status and the source digest the pipeline settles itself"

	}, {

		publishable: required(boolean, {
			name: "Fit for Publication",
			description: "Whether the event is to be carried downstream, being an event and not yet past"
		}),

		url: required(url, {
			name: "Source Address",
			description: "The address the source document was retrieved from"
		}),

		digest: required(string, {
			name: "Source Digest",
			description: `
				A unique digest of the source document the event was extracted from, identifying the content the
				document carried rather than the document itself, so that a later run tells by comparison whether
				the source has since changed and the event is to be extracted again.
			`
		})

	});
}

export function Reported() {
	return resource({

		name: "Reported Event",
		description: "An academic or cultural event as a source document describes it"

	}, {

		event: required(boolean, {
			name: "Single Event",
			description: `
				Whether the document describes a single event; false for an index or listing, a page carrying no event
				content, and a page mentioning events only in passing. An event happening more than once is still a
				single event.
			`
		}),

		// the original-language properties precede the English ones, so that the text is stated as written before it is
		// translated: generated in the other order, a description was left in the document's language on a third of
		// the foreign pages of the sample

		localTitle: optional(string, {
			name: "Original Title",
			description: `
				The title of the event alone in the language the document is written in, stripped of the same page
				furniture as the English title; left out where the document is written in English.
			`
		}),

		localSummary: optional(string, {
			name: "Original Summary",
			description: `
				A plain text summary in the language the document is written in, of 250 to 300 characters and never
				more, with no markdown formatting; left out where the document is written in English.
			`
		}),

		localDescription: optional(string, {
			name: "Original Description",
			description: `
				The complete descriptive text in the language the document is written in, in markdown format, covering
				the same text as the English description; left out where the document is written in English.
			`
		}),

		title: required(string, {
			name: "Event Title",
			description: `
				The title of the event alone in English, stripped of the page furniture the document builds its heading
				out of: a site name, a publication or section name, a tagline and a breadcrumb trail.
			`
		}),

		summary: optional(string, {
			name: "Short Summary",
			description: "A plain text summary in English of 250 to 300 characters and never more, with no markdown formatting"
		}),

		description: required(string, {
			name: "Full Description",
			description: `
				The complete descriptive text in English as the document includes it, in markdown format, carrying over
				neither the H1 heading stating the title nor navigation, listings of other events or the page as a
				whole.
			`
		}),

		startDate: required(date, {
			name: "First Day",
			description: "The date the event starts on, resolving relative dates against the current date"
		}),

		startTime: optional(time, {
			name: "Starting Hour",
			description: `
				The local time a clock at the venue reads as the event starts, whatever notation the document states it
				in; left out for a recurring event, which has no start time of its own.
			`
		}),

		endDate: optional(date, {
			name: "Last Day",
			description: "The date the event ends on, resolving relative dates against the current date"
		}),

		endTime: optional(time, {
			name: "Closing Hour",
			description: `
				The local time a clock at the venue reads as the event ends, whatever notation the document states it
				in; left out for a recurring event, which has no end time of its own.
			`
		}),

		entryFees: optional(string, {
			name: "Cost of Entry",
			description: `
				Whether the event is free or paid, stated only where the document leaves no doubt and never drawn from a
				registration requirement.
			`
		}),

		attendanceMode: optional(string, {
			name: "Way of Attending",
			description: "Whether the event is attended offline, online or in both modes"
		}),

		attendanceURL: optional(url, {
			name: "Online Address",
			description: "The address the event is attended at, stated only where attendance is online or mixed"
		}),

		venueName: optional(string, {
			name: "Venue Name",
			description: "The name of the venue, as the document states it"
		}),

		venueAddress: optional(string, {
			name: "Street Address",
			description: "The street address of the venue, as the document states it"
		}),

		venueCity: optional(string, {
			name: "City",
			description: "The city the venue is in, as the document states it"
		}),

		imageURL: optional(url, {
			name: "Image URL",
			description: "The address of the image illustrating the event, stated only where reasonably sure"
		}),

		imageCredits: optional(string, {
			name: "Picture Credits",
			description: "The credits or copyright of the image, as the document states them"
		}),

		language: required(tag, {
			name: "Document Language",
			description: `
				The language the document is written in, as a 2-letter ISO tag, never the English the properties are
				stated in.
			`
		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function extract(pipeline: string): Task<Retrieved, State<typeof Extracted>> {

	const ai = service(createGoogleAI);

	return retrieved => pipe(
		(items(retrieved))
		(flat(map(async ({ url, document }) => pipe(
			(items([await generate(document, models)]))
			(filter(response => isGenerated(url, response)))
			(map(response => json<State<typeof Reported>>(response)))
			(map(reported => ({

				...reported,

				startTime: local(reported.startTime),
				endTime: local(reported.endTime)

			})))
			(when(extracted => extracted.event, validate(Reported), feed => feed))
			(map(extracted => ({

				publishable: extracted.event && !isStaleEvent(extracted),

				url,
				digest: digest(document),

				...extracted

			})))
		))))
	);


	async function generate(document: Markdown, [model, ...fallbacks]: readonly string[]): Promise<GenerateContentResponse> {

		const response = await ai.models.generateContent({

			model,

			contents: [
				markdown`
					- date: ${getDate()}
				`,
				document
			],

			config: {

				labels: { pipe: pipeline },

				seed: 0,
				temperature: 0,
				maxOutputTokens: budget(Budget, [document]),

				systemInstruction: await getResource(".sys.md", import.meta.url),

				responseMimeType: "application/json",
				responseJsonSchema: schema(Reported)

			}

		});

		if ( response.candidates?.[0]?.finishReason === FinishReason.MAX_TOKENS && fallbacks.length > 0 ) {

			logger.warning`cut-off extraction by <${model}>: retrying with <${fallbacks[0]}>`;

			return generate(document, fallbacks);

		} else {

			return response;

		}

	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Strips the zone designator the model appends to a local time.
 *
 * The times are asked for as the local time a clock at the venue reads, with no zone, yet the model closes one page in
 * twenty with a lowercase `z`, which the time shape rejects and which would mean UTC if it were well-formed; the
 * designator is dropped rather than the page.
 */
function local(time: undefined | string): undefined | string {
	return time?.replace(/z$/i, "");
}

function isGenerated(url: string, response: GenerateContentResponse): boolean {

	const reason = response.candidates?.[0]?.finishReason;

	if ( reason === FinishReason.STOP && response.text ) {

		return true;

	} else {

		logger.warning`incomplete generation <${reason}> for <${url}>`;

		return false;

	}

}
