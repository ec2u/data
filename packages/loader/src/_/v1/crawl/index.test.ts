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
import { resolve } from "@grafctory/core/resource";
import { readdir, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { Memory } from "../sync/index.js";
import { address, listed, Page, Pages, Unserved } from "./index.core.js";
import * as crawl from "./index.js";


describe("public API", () => {

	it("offers the entry points of a sink reading web pages, and nothing else", async () => {
		expect(Object.keys(crawl).sort()).toEqual(["isRead", "prober", "read", "tracker"]);
	});

});

describe("dependencies", () => {

	it("reaches the generic support through its public API alone", async () => {

		const modules = (await readdir(import.meta.dirname)).filter(name => name.endsWith(".ts"));

		const reached = (await Promise.all(modules.map(async name =>
			[...(await readFile(`${import.meta.dirname}/${name}`, "utf8")).matchAll(/from "\.\.\/sync\/([^"]+)"/g)]
				.map(([, module]) => module)
		))).flat();

		expect([...new Set(reached)]).toEqual(["index.js"]);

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

	it("extends the record kept of every entry, and no hub resource", async () => {
		expect(Page().parents).toEqual([Memory]);
	});

	it("states what every record states and what a kept page adds, with no dataset membership and no label", async () => {
		expect(Object.keys(Page().members).sort()).toEqual([
			...Object.keys(Memory().members), "content", "size", "location", "media", "asked", "outcome"
		].sort());
	});

	it("names every property of its own in the hub vocabulary", async () => {

		const inherited = Object.keys(Memory().members);
		const own = Object.entries(Page().members).filter(([name]) => !inherited.includes(name));

		expect(own.map(([name, { forward }]) => [name, forward]))
			.toEqual(own.map(([name]) => [name, resolve(base, `terms#${name}`)]));

	});

	it("keeps the class of the records already stored", async () => {
		expect(Page().class).toBe(ec2u.Page);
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
			.toEqual([Memory().members.source.forward, page.asked.forward, page.outcome.forward]);

	});

});
