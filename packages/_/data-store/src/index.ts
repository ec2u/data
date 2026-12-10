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

import { integer } from "@grafctory/blue/number";
import { id, optional, required, resource } from "@grafctory/blue/resource";
import { iri, string, text, timestamp } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { opt, type Optional } from "@grafctory/core";
import { type Awaitable } from "@grafctory/core/async";
import { base, createNamespace, resolve } from "@grafctory/core/resource";
import type { Markdown } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import { createStore } from "@grafctory/data-store";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { find } from "@grafctory/flow/sinks";
import { service } from "@grafctory/gear";
import { createFetch, type Fetch } from "@grafctory/http";
import type { Store } from "@grafctory/keep";
import { denoise, focus, html, untag } from "@grafctory/mime-xml";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { content, outcome, timeline } from "./index.core.js";

export * from "./retrieve.js";


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Terms of page records.
 */
const terms = createNamespace(base[""], [

	"Page",

	"url",
	"status",
	"error",
	"source",
	"content",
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
 * Returns the kept copy of a page while it is current, and checks the page again otherwise. A failed check keeps the
 * content of the last successful fetch.
 *
 * @param url The URL of the page
 * @param options Retrieval options
 * @param options.age The oldest check, in milliseconds, accepted as current; any kept copy is accepted if omitted
 *
 * @returns The page as last checked
 */
export type Retriever = (url: string, options?: {

	readonly age?: number

}) => Promise<Page>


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

			name: "Raw HTML",
			description: "HTML source of the page, as last served."

		}),

		content: optional(string, {

			name: "Main Content",
			description: "Main content of the page, with request noise removed."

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
 *     of an unchanged page; defaults to a generic cleaner dropping request noise, navigation and listings
 * @param options.store The page store; defaults to the bound store service
 * @param options.fetch The HTTP client; defaults to the bound fetch service
 *
 * @returns A page retriever
 */
export function createRetriever({

	clean = main,
	store = service(createStore),
	fetch = service(createFetch)

}: {

	readonly clean?: (source: string) => Awaitable<Markdown>
	readonly store?: Store
	readonly fetch?: Fetch

} = {}): Retriever {

	return async (url, { age = Infinity } = {}) => {

		// identified by a digest of the URL, as the store rejects IRIs with a query or fragment

		const entry = resolve(base[""], `/pages/${createHash("sha256").update(url).digest("hex")}`);

		const kept = await store.lookup({
			entry,
			shape: Page,
			model: {
				id: {}, url: {}, location: {},
				checked: {}, fetched: {}, changed: {},
				status: {}, error: {},
				source: {}, content: {}
			}
		});

		const page = kept === undefined ? undefined : unpack(kept);

		return page?.checked !== undefined && Date.now()-Date.parse(page.checked) <= age
			? page
			: check(entry, url, page);

	};


	/**
	 * Checks a page and stores the outcome.
	 */
	async function check(entry: string, url: string, kept: Optional<Page>): Promise<Page> {

		const checked = new Date().toISOString();
		const response = await fetch(url);

		const page: Page = immutable({
			id: entry, url, ...(response.ok ? await fetched(response, checked, kept) : {
				...kept,
				checked,
				status: response.status,
				error: response.headers.get("Proxy-Status")?.match(/;\s*error=([\w-]+)/)?.[1]
			})
		});

		await store.insert({ entry, shape: Page, state: pack(page) });

		return page;

	}

	/**
	 * Records a successful check.
	 */
	async function fetched(
		response: Response,
		checked: string,
		kept: Optional<Page>
	): Promise<Omit<Page, "id" | "url">> {

		const source = await response.text();
		const content = await clean(source);

		return immutable({
			location: response.url,
			checked,
			fetched: checked,
			changed: content === kept?.content ? kept.changed : checked,
			status: response.status,
			source,
			content
		});

	}


	/**
	 * Compresses the source and content of a page for storage.
	 */
	function pack(page: Page): Page {

		return immutable({
			...page,
			source: opt(page.source, source => gzipSync(source).toString("base64")),
			content: opt(page.content, content => gzipSync(content).toString("base64"))
		});

	}

	/**
	 * Restores the source and content of a stored page.
	 */
	function unpack(page: Page): Page {

		return immutable({
			...page,
			source: opt(page.source, source => gunzipSync(Buffer.from(source, "base64")).toString()),
			content: opt(page.content, content => gunzipSync(Buffer.from(content, "base64")).toString())
		});

	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Extracts the main content of a page, dropping request noise, navigation and listings.
 */
async function main(source: string): Promise<Markdown> {

	return await pipe(
		(items([source]))
		(html())
		(denoise())
		(focus())
		(untag())
		(find())
	) ?? "";

}
