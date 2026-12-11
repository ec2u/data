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

import { opt, type Optional, type URLLike } from "@grafctory/core";
import { immutable } from "@grafctory/core/values";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import { createFetch } from "@grafctory/http";
import { gunzipSync, gzipSync } from "node:zlib";
import { Page } from "./index.js";
import { uuid } from "@kxta/core/uuid.js";


/**
 * Retrieves a web page.
 *
 * Returns the kept copy of a page while it is current, and checks the page again otherwise. A failed check keeps the
 * snapshot of the last successful fetch. Pages are kept in the bound store and fetched with the bound client, so every
 * caller shares the same pages.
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

	// normalised as the location a response reports, so every spelling of an address names the same page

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
