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

/**
 * Shared cache of web pages for crawling pipelines.
 *
 * Keeps the last known state of every page a pipeline reads, so that pipelines crawling the same site share their
 * requests, and a page is requested again only once it is older than the caller accepts. A page that fails keeps the
 * snapshot of its last successful fetch, so pipelines can go on reading a site through a temporary outage. The status
 * of the last request still tells a page that is down from one that is gone for good.
 *
 * @module
 */

import { integer } from "@grafctory/blue/number";
import { id, optional, required, resource } from "@grafctory/blue/resource";
import { iri, string, text, timestamp } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { opt, type Optional, type URLLike } from "@grafctory/core";
import { base } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import { createFetch } from "@grafctory/http";
import { gunzipSync, gzipSync } from "node:zlib";
import { uuid } from "@kxta/core/uuid.js";
import { content, outcome, timeline } from "./page.core.js";


/**
 * Web page as last checked.
 *
 * Carries the outcome of the last request and the snapshot of the last successful one, kept while the page fails.
 */
export type Page = State<typeof Page>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Web page retrieved from a remote source.
 *
 * A page is identified by its URL and shared by every reader. It records facts, not policy: each caller decides when
 * the page is due for a new check, and what in its snapshot counts as content rather than noise.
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


		url: required(iri({ variant: "browsable" }), {

			name: "Requested Address",
			description: "Web address the page is requested at."

		}),

		location: optional(iri({ variant: "browsable" }), {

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
 * Retrieves a web page.
 *
 * Returns the kept copy of a page while it is current, and checks the page again otherwise. Every spelling of the same
 * address names the same page. An unsuccessful response is recorded on the page rather than thrown: its status and
 * cause are updated, and the snapshot of the last successful fetch is kept for callers to go on reading.
 *
 * Pages are kept in the store bound to `createStore` and fetched with the client bound to `createFetch`. Both services
 * must be bound before the call, and every caller sharing the same bindings shares the same pages and requests.
 *
 * @param url The URL of the page
 * @param options Retrieval options
 * @param options.age The oldest check, in milliseconds, accepted as current; any kept copy is accepted if omitted
 *
 * @returns A promise resolving to the page as last checked
 */
export async function retrieve(url: URLLike, {

	age = Infinity

}: {

	readonly age?: number

} = {}): Promise<Page> {

	const store = service(createStore);
	const fetch = service(createFetch);

	// normalised as the location a response states, so every spelling of an address names the same page

	const href = new URL(url).href;

	// derived from the URL alone, so every retrieval of a page finds the same record

	const entry = `urn:uuid:${uuid(href)}`;

	const stored = await store.lookup({
		entry,
		shape: Page,
		model: {
			id: {}, url: {}, location: {},
			checked: {}, fetched: {}, changed: {},
			status: {}, error: {},
			snapshot: {}
		}
	});

	const page = stored === undefined ? undefined : unpack(stored);

	return page?.checked !== undefined && Date.now()-Date.parse(page.checked) <= age
		? page
		: check(entry, href, page);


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
