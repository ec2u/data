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

import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { filter, map } from "@grafctory/flow/tasks";
import { bind, executor } from "@grafctory/gear";
import { createFetch, type Fetch } from "@grafctory/http";
import { describe, expect, it } from "vitest";
import { type Cleaner, type Failed, isRead, main, type Read, read, restore } from "./read.js";
import type { Snapshot } from "./snapshot.js";


const url = "https://example.com/page";

/**
 * A cleaner stating the address it was given and the text of the page it read.
 */
const echo: Cleaner = location => responses => pipe(
	(items(responses))
	(map(async response => `${location} ${await response.text()}`))
);

/**
 * A cleaner reading nothing from any page.
 */
const blank: Cleaner = () => responses => pipe(
	(items(responses))
	(map(response => response.text()))
	(filter(() => false))
);


describe("main()", () => {

	async function clean(html: string, location = url) {
		return restore(main(), { location, body: new TextEncoder().encode(html) });
	}

	it("reads the main content of a page, leaving navigation out", async () => {

		const document = await clean("<html><body><nav><a href='/'>Home</a></nav><main><h1>Title</h1><p>Text</p></main></body></html>");

		expect(document).toContain("# Title");
		expect(document).toContain("Text");
		expect(document).not.toContain("Home");

	});

	it("resolves references against the address the page was served from", async () => {

		expect(await clean("<html><body><main><p><a href='other'>Other</a></p></main></body></html>", "https://example.com/dir/page"))
			.toContain("(https://example.com/dir/other)");

	});

});

describe("read()", () => {

	/**
	 * Reads the pages at `urls` with `clean`, served by `client`.
	 */
	async function reading(client: Fetch, clean: Cleaner, ...urls: readonly string[]): Promise<readonly (Read | Failed)[]> {
		return executor(bind(createFetch, () => client))(() => pipe(
			(items(urls))
			(read(clean))
			(toArray())
		));
	}

	const serving: Fetch = async () => new Response("<p>page</p>", { headers: { "Content-Type": "text/html" } });

	it("reads each page from the page as received, listed under the address it was asked for", async () => {

		expect(await reading(serving, echo, url)).toEqual([{
			url,
			snapshot: { location: url, media: "text/html", body: new TextEncoder().encode("<p>page</p>") },
			document: `${url} <p>page</p>`
		}]);

	});

	it("reports a page the source failed to serve, never reading its error page as content", async () => {

		const missing: Fetch = async () => new Response("<p>error</p>", { status: 404, statusText: "Not Found" });

		expect(await reading(missing, echo, url)).toEqual([{
			url,
			failure: { outcome: "missing", status: 404, reason: "Not Found" }
		}]);

	});

	it("reports a page whose host gives no answer, reading the pages after it", async () => {

		const unreachable = "https://unreachable.example.com/page";

		const client: Fetch = async input => (input instanceof Request ? input.url : String(input)).startsWith(unreachable)
			? Promise.reject(new TypeError("fetch failed", { cause: Object.assign(new Error(), { code: "ETIMEDOUT" }) }))
			: serving(input);

		expect(await reading(client, echo, unreachable, url)).toEqual([
			{ url: unreachable, failure: { outcome: "unavailable", reason: expect.stringContaining("ETIMEDOUT") } },
			expect.objectContaining({ url, document: `${url} <p>page</p>` })
		]);

	});

	it("yields nothing for a page the cleaner reads nothing from", async () => {
		expect(await reading(serving, blank, url)).toEqual([]);
	});

});

describe("restore()", () => {

	const kept: Snapshot = {
		location: "https://example.com/moved",
		media: "text/html",
		body: new TextEncoder().encode("<p>kept</p>")
	};

	it("reads a snapshot with the address it was served from", async () => {
		expect(await restore(echo, kept)).toBe("https://example.com/moved <p>kept</p>");
	});

	it("reads nothing from a snapshot the cleaner reads nothing from", async () => {
		expect(await restore(blank, kept)).toBeUndefined();
	});

});

describe("isRead()", () => {

	it("tells a page read from a failed request", async () => {

		const snapshot: Snapshot = { location: url, body: new Uint8Array() };

		expect(isRead({ url, snapshot, document: "" })).toBeTruthy();
		expect(isRead({ url, failure: { outcome: "missing", status: 404, reason: "Not Found" } })).toBeFalsy();

	});

});
