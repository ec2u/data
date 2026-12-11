/*
 * Copyright © 2026 Metreeca srl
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
import { opt, type Optional, type URLLike } from "@grafctory/core";
import { base, resolve } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import { createFetch, type Fetch } from "@grafctory/http";
import type { Store } from "@grafctory/keep";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { content, outcome, timeline } from "./page.core.js";


/**
 * Web page as last checked.
 *
 * Carries the outcome of the last request and the snapshot of the last successful one, kept while the page fails.
 */
export type Page = State<typeof Page>

/**
 * Page retriever.
 *
 * Returns the kept copy of a page while it is current, and checks the page again otherwise. A failed check keeps the
 * snapshot of the last successful fetch.
 *
 * @param url The URL of the page
 * @param options Retrieval options
 * @param options.age The oldest check, in milliseconds, accepted as current; any kept copy is accepted if omitted
 *
 * @returns The page as last checked
 */
export type Retriever = (url: URLLike, options?: {

	readonly age?: number

}) => Promise<Page>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Web page shape.
 *
 * A page is identified by its URL and shared by every reader. It records facts, not policy: each caller decides
 * whether a page is due for a new check, and reads the snapshot in its own terms, as what counts as the content of a
 * page and as noise depends on the reader.
 */
export function Page() {
	return resource({

		class: base.Page,

		name: "Web Page",
		description: "Web page retrieved from a remote source.",

		validators: [
			timeline,
			outcome,
			content
		]

	}, {

		id: id(),


		url: required(iri, {

			name: "Address",
			description: "Web address the page is requested at."

		}),

		location: optional(iri, {

			name: "Served Address",
			description: "Web address the page was last served from, after redirects."

		}),


		checked: optional(timestamp(), {

			name: "Last Checked",
			description: "UTC timestamp of the last request for the page."

		}),

		fetched: optional(timestamp(), {

			name: "Last Fetched",
			description: "UTC timestamp of the last successful request for the page."

		}),

		changed: optional(timestamp(), {

			name: "Last Changed",
			description: "UTC timestamp of the last request finding the page snapshot changed."

		}),


		status: required(integer({

			minInclusive: 0,
			maxInclusive: 599

		}), {

			name: "HTTP Status",
			description: "HTTP status code of the last request."

		}),

		error: optional(text, {

			name: "Failure Cause",
			description: "Cause of the last request failing."

		}),

		snapshot: optional(string, {

			name: "Page Snapshot",
			description: "HTML of the page, as last served."

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a page retriever.
 *
 * Also identifies the retriever service. The execution binds it once, so every caller shares the same pages.
 *
 * @param options Retriever options
 * @param options.store The page store; defaults to the bound store service
 * @param options.fetch The HTTP client; defaults to the bound fetch service
 *
 * @returns A page retriever
 */
export function createRetriever({

	store = service(createStore),
	fetch = service(createFetch)

}: {

	readonly store?: Store
	readonly fetch?: Fetch

} = {}): Retriever {

	return async (address, { age = Infinity } = {}) => {

		// normalised as the location a response reports, so every spelling of an address names the same page

		const url = new URL(address).href;

		// identified by a digest of the URL, as the store rejects IRIs with a query or fragment

		const entry = resolve(base[""], `/pages/${createHash("sha256").update(url).digest("hex")}`);

		const kept = await store.lookup({
			entry,
			shape: Page,
			model: {
				id: {}, url: {}, location: {},
				checked: {}, fetched: {}, changed: {},
				status: {}, error: {},
				snapshot: {}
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

		const snapshot = await response.text();

		return immutable({
			location: response.url,
			checked,
			fetched: checked,
			changed: snapshot === kept?.snapshot ? kept.changed : checked,
			status: response.status,
			snapshot
		});

	}


	/**
	 * Compresses the snapshot of a page for storage.
	 */
	function pack(page: Page): Page {

		return immutable({
			...page,
			snapshot: opt(page.snapshot, snapshot => gzipSync(snapshot).toString("base64"))
		});

	}

	/**
	 * Restores the snapshot of a stored page.
	 */
	function unpack(page: Page): Page {

		return immutable({
			...page,
			snapshot: opt(page.snapshot, snapshot => gunzipSync(Buffer.from(snapshot, "base64")).toString())
		});

	}

}
