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

import { base, ec2u } from "@ec2u/data-shared";
import { date, iri, string } from "@grafctory/blue/string";
import { resolve } from "@grafctory/core/resource";
import { createStore, type Delta } from "@grafctory/data-store";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { bind, executor } from "@grafctory/gear";
import type { Store } from "@grafctory/keep";
import { describe, expect, it } from "vitest";
import { address, delist, entered, filed, listed, Page, pages, Pages, recall, Unserved } from "./records.js";


const source = "https://data.ec2u.eu/pages/units/test";
const url = "https://example.com/page";


/**
 * Runs `task` against a stand-in for the store holding the records `stored`, answering both the listing of the records
 * of {@link source} and the retrieval of a single record.
 */
async function storing<V>(
	stored: Readonly<Record<string, object>>,
	task: () => Promise<V>
): Promise<V> {

	// ;(cast) a stand-in for the store, answering only the two retrievals the page records take

	const store = {

		lookup: async ({ entry, shape }: { entry: string, shape: () => unknown }) => (shape(), entry === pages.id
				? { id: pages.id, resources: Object.entries(stored).map(([id, record]) => ({ id, ...record })) }
				: { id: entry, ...stored[entry] }
		)

	} as unknown as Store;

	return executor(bind(createStore, () => store))(task);

}


describe("pages", () => {

	it("states nothing but its identifier, as the records form no dataset of the hub", async () => {
		expect(pages).toEqual({ id: resolve(base, "/pages/") });
	});

});

describe("filed()", () => {

	it("files the pages of a pipe under the page record directory", async () => {
		expect(filed("/units/test")).toBe(resolve(base, "/pages/units/test"));
	});

	it("files a pipe named with or without its leading slash under the same source", async () => {
		expect(filed("/units/test")).toBe(filed("units/test"));
	});

});

describe("listed()", () => {

	it("names the record of a page after its address", () => {

		expect(listed("https://example.org/page")).toBe("https://example.org/page");

	});

	it("escapes the query and the fragment the store takes in no name", () => {

		expect(listed("https://example.org/page.aspx?id=1&x=2#top")).toBe("https://example.org/page.aspx%3Fid=1&x=2%23top");

	});

	it("leaves a name as it is when named again", () => {

		const id = listed("https://example.org/page.aspx?id=1#top");

		expect(listed(id)).toBe(id);

	});

});

describe("address()", () => {

	it("recovers the address a record is named after", () => {

		const url = "https://example.org/page.aspx?id=1&x=2#top";

		expect(address(listed(url))).toBe(url);

	});

});

describe("Pages()", () => {

	it("assembles", async () => {
		expect(() => Pages()).not.toThrow();
	});

	it("extends no dataset", async () => {
		expect(Pages().parents).toEqual([]);
	});

	it("lists the records", async () => {
		expect(Object.keys(Pages().members)).toEqual(["id", "resources"]);
	});

});

describe("Page()", () => {

	it("assembles", async () => {
		expect(() => Page()).not.toThrow();
	});

	it("extends no hub resource", async () => {
		expect(Page().parents).toEqual([]);
	});

	it("states no dataset membership and no label", async () => {
		expect(Object.keys(Page().members)).toEqual([
			"id", "source", "digest", "fetched", "crawled", "changes", "failures", "content", "size", "location", "media",
			"asked", "outcome"
		]);
	});

	it("names every property in the hub vocabulary", async () => {

		const { id, ...properties } = Page().members;

		expect(Object.entries(properties).map(([name, { forward }]) => [name, forward]))
			.toEqual(Object.keys(properties).map(name => [name, resolve(base, `terms#${name}`)]));

	});

	describe("records already stored", () => {

		// records written under the previous model must keep reading: class, predicates and ranges are frozen

		const { source, digest, fetched, crawled } = Page().members;

		it("keeps the class", async () => {
			expect(Page().class).toBe(ec2u.Page);
		});

		it("keeps the predicates", async () => {
			expect([source.forward, digest.forward, fetched.forward, crawled.forward])
				.toEqual([ec2u.source, ec2u.digest, ec2u.fetched, ec2u.crawled]);
		});

		it("keeps the value types", async () => {
			expect([source.range.shape, digest.range.shape, fetched.range.shape, crawled.range.shape])
				.toEqual([iri, string, date, date]);
		});

		it("keeps the cardinalities", async () => {
			expect([source.range, digest.range, fetched.range, crawled.range].map(({ minCount, maxCount }) => [
				minCount, maxCount
			])).toEqual([[1, 1], [undefined, 1], [undefined, 1], [undefined, 1]]); // a page that only ever failed has no digest
		});

	});

});

describe("Unserved()", () => {

	it("assembles", async () => {
		expect(() => Unserved()).not.toThrow();
	});

	it("states a failed request on the record of its page", async () => {
		expect(Unserved().class).toBe(Page().class);
	});

	it("leaves the fingerprint and the content of the page alone", async () => {
		expect(Object.keys(Unserved().members)).toEqual(["id", "source", "asked", "outcome"]);
	});

	it("names its properties as the page record does", async () => {

		const { source, asked, outcome } = Unserved().members;
		const page = Page().members;

		expect([source.forward, asked.forward, outcome.forward])
			.toEqual([page.source.forward, page.asked.forward, page.outcome.forward]);

	});

});

describe("entered()", () => {

	it("names the record of an entry under its source, one per name", async () => {

		expect(entered(source, "unit-1")).toMatch(new RegExp(`^${source}/\\w+$`));
		expect(entered(source, "unit-1")).toBe(entered(source, "unit-1"));
		expect(entered(source, "unit-1")).not.toBe(entered(source, "unit-2"));

	});

});

describe("delist()", () => {

	async function delisting(stored: readonly string[], scanned: readonly string[], along?: (id: string) => readonly Delta[]) {
		return storing(Object.fromEntries(stored.map(id => [id, { source }])), () => pipe(
			(items(scanned))
			(delist(source, along))
			(toArray())
		));
	}

	it("retracts the records of the pages the scan no longer names", async () => {

		expect(await delisting(["a", "b", "c"], ["a", "b"])).toEqual([["c", Page, null]]);

	});

	it("follows each retraction with what the page takes with it", async () => {

		expect(await delisting(["a", "b", "c"], ["a", "b"], id => [[`${id}/event`, Page, null]]))
			.toEqual([["c", Page, null], ["c/event", Page, null]]);

	});

	it("retracts nothing on a scan leaving in place less than half of the records", async () => {

		expect(await delisting(["a", "b", "c", "d", "e"], ["a", "b"])).toEqual([]);

	});

	it("keeps the record of a scanned address carrying a query", async () => {

		expect(await delisting(["a%3Fid=1", "b", "c"], ["a?id=1", "b"])).toEqual([["c", Page, null]]);

	});

});

describe("recall()", () => {

	it("recalls the records of the source by identifier", async () => {

		const records = await storing({ [url]: { digest: "a", fetched: "2026-11-01", changes: 2 } }, () =>
			recall({ source, force: false, known: new Set() }).records
		);

		expect(records).toEqual(new Map([
			[url, { id: url, digest: "a", fetched: "2026-11-01", changes: 2 }]
		]));

	});

	it("recalls the keys carried over, once known", async () => {

		const known = Promise.resolve(new Set(["a"]));

		expect(await storing({}, () => recall({ source, force: false, known }).legacy)).toEqual(new Set(["a"]));

	});

	it("counts the readings held as records or as carried keys, whichever is more", async () => {

		const stored = { [url]: { digest: "a" }, [`${url}/2`]: { digest: "b" } };

		expect(await storing(stored, () => recall({ source, force: false, known: new Set(["a", "b", "c"]) }).held)).toBe(3);
		expect(await storing(stored, () => recall({ source, force: false, known: new Set(["a"]) }).held)).toBe(2);

	});

	it("recalls nothing under force", async () => {

		const recalled = await storing({ [url]: { digest: "a" } }, async () => {

			const { records, legacy, held } = recall({ source, force: true, known: new Set(["a"]) });

			return [await records, await legacy, await held];

		});

		expect(recalled).toEqual([new Map(), new Set(), 0]);

	});

});
