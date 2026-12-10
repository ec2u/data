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

import { base as hub } from "@ec2u/data-shared";
import { integer } from "@grafctory/blue/number";
import { id, optional, required, resource } from "@grafctory/blue/resource";
import { iri, markdown, string, text, timestamp } from "@grafctory/blue/string";
import { type Optional } from "@grafctory/core";
import { type Awaitable } from "@grafctory/core/async";
import type { State } from "@grafctory/blue/value";
import { base, createNamespace, resolve } from "@grafctory/core/resource";
import type { Markdown } from "@grafctory/core/strings";
import { createStore } from "@grafctory/data-store";
import type { Store } from "@grafctory/keep";
import { service } from "@grafctory/gear";
import { createFetch, type Fetch } from "@grafctory/http";
import { digest } from "@grafctory/mime-json";
import { gzipSync } from "node:zlib";
import { content, outcome, timeline } from "./pages.core.js";


/**
 * Terms of page records.
 */
export const terms = createNamespace(base[""], [

	"Page",

	"url",
	"status",
	"error",
	"source",
	"content",
	"digest",
	"location",
	"checked",
	"fetched",
	"changed"

]);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Web page as last checked.
 *
 * Carries the outcome of the latest request and the content of the latest successful one, which stays available
 * while the page fails to answer.
 */
export type Page = State<typeof Page>

/**
 * Page retriever.
 *
 * Returns the kept copy of a page if it is current, and checks the page again otherwise. A failed check keeps the
 * content of the last successful fetch.
 */
export type Retriever = (url: string, opts?: RetrieverOpts) => Promise<Page>

/**
 * Page retriever options.
 */
export type RetrieverOpts = {

	/**
	 * The oldest check, in milliseconds, accepted as current; any kept copy is accepted if omitted.
	 */
	readonly age?: number

}



////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Web page shape.
 *
 * A page is identified by its URL and shared by every reader. It records facts, not policy: each caller decides
 * whether a page is due for a new check.
 */
export function Page() {
	return resource({

		space: terms,
		class: terms.Page,

		name: "Page",
		description: "Web page retrieved from a remote source.",

		validators: [
			timeline,
			outcome,
			content
		]

	}, {

		id: id(),


		url: required(iri, {

			name: "URL",
			description: "Web address the page is requested at."

		}),

		location: optional(iri, {

			name: "Location",
			description: "Web address the page was last served from, after redirects."

		}),


		checked: optional(timestamp(), {

			name: "Last Checked",
			description: "UTC timestamp of the latest request for the page."

		}),

		fetched: optional(timestamp(), {

			name: "Last Fetched",
			description: "UTC timestamp of the latest successful request for the page."

		}),

		changed: optional(timestamp(), {

			name: "Last Changed",
			description: "UTC timestamp of the latest request finding the page content changed."

		}),


		status: required(integer({

			minInclusive: 0,
			maxInclusive: 599

		}), {

			name: "HTTP Status",
			description: "HTTP status code of the latest request."

		}),

		error: optional(text, {

			name: "Network Error",
			description: "Cause of the latest request failing with no response from the server."

		}),


		source: optional(string, {

			name: "Source",
			description: "Compressed HTML source of the page, as last served."

		}),

		content: optional(markdown, {

			name: "Content",
			description: "Main content of the page, with request noise removed."

		}),

		digest: optional(string, {

			name: "Digest",
			description: "Digest of the page content."

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a page retriever.
 *
 * Also identifies the retriever service. The execution binds it once, so every caller shares the same pages and reads
 * them the same way.
 *
 * @param options Retriever options
 * @param options.clean Extracts the main content of a page from its HTML; must yield the same content for two fetches
 *     of an unchanged page
 * @param options.store The page store; defaults to the bound store service
 * @param options.fetch The HTTP client; defaults to the bound fetch service
 *
 * @returns A page retriever
 *
 * @throws {@link !Error Error} If called without options, that is when no retriever is bound
 */
export function createRetriever(options?: {

	readonly clean: (source: string) => Awaitable<Markdown>
	readonly store?: Store
	readonly fetch?: Fetch

}): Retriever {

	if ( options === undefined ) {

		throw new Error("undefined retriever service");

	} else {

		const { clean, store = service(createStore), fetch = service(createFetch) } = options;

		return async (url, { age = Infinity } = {}) => {

			const entry = identify(url);

			const kept = await store.lookup({
				entry,
				shape: Page,
				model: {
					id: {}, url: {}, location: {},
					checked: {}, fetched: {}, changed: {},
					status: {}, error: {},
					source: {}, content: {}, digest: {}
				}
			});

			return kept !== undefined && kept.checked !== undefined && Date.now() - Date.parse(kept.checked) <= age
				? kept
				: check(entry, url, kept);

		};


		/**
		 * Checks a page and stores the outcome.
		 */
		async function check(entry: string, url: string, kept: Optional<Page>): Promise<Page> {

			const checked = new Date().toISOString();
			const response = await fetch(url);

			const page: Page = {
				id: entry, url, ...(response.ok
					? await fetched(response, checked, kept, clean)
					: failed(response, checked, kept)
				)
			};

			await store.insert({ entry, shape: Page, state: page });

			return page;

		}

	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

type Outcome = Omit<Page, "id" | "url">


/**
 * Identifies a page record by a digest of its URL, as the store rejects IRIs with a query or fragment.
 */
function identify(url: string): string {

	return resolve(hub, `/pages/${digest(url)}`);

}

/**
 * Records a successful check.
 */
async function fetched(
	response: Response,
	checked: string,
	kept: Optional<Page>,
	clean: (source: string) => Awaitable<Markdown>
): Promise<Outcome> {

	const source = await response.text();
	const content = await clean(source);
	const hash = digest(content);

	return {
		location: response.url,
		checked,
		fetched: checked,
		changed: hash === kept?.digest ? kept.changed : checked,
		status: response.status,
		source: gzipSync(source).toString("base64"),
		content,
		digest: hash
	};

}

/**
 * Records a failed check.
 */
function failed(response: Response, checked: string, kept: Optional<Page>): Outcome {

	return {
		...kept,
		checked,
		status: response.status,
		error: response.headers.get("Proxy-Status")?.match(/;\s*error=([\w-]+)/)?.[1]
	};

}
