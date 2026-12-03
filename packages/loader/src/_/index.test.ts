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
import { describe, expect, it } from "vitest";
import { address, filed, listed, Page, pages, Pages, Request } from "./index.js";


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

describe("Request()", () => {

	it("assembles", async () => {
		expect(() => Request()).not.toThrow();
	});

	it("states a failed request on the record of its page", async () => {
		expect(Request().class).toBe(Page().class);
	});

	it("leaves the fingerprint and the content of the page alone", async () => {
		expect(Object.keys(Request().members)).toEqual(["id", "source", "asked", "outcome"]);
	});

	it("names its properties as the page record does", async () => {

		const { source, asked, outcome } = Request().members;
		const page = Page().members;

		expect([source.forward, asked.forward, outcome.forward])
			.toEqual([page.source.forward, page.asked.forward, page.outcome.forward]);

	});

});
