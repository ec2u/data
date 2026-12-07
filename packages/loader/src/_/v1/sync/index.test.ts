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
import { directory, entered, filed, Memories, Memory, Spending } from "./index.core.js";
import * as sync from "./index.js";


const source = "https://data.ec2u.eu/pages/units/test";


describe("public API", () => {

	it("offers the entry points of a sink and of the probe of a pipe", async () => {

		expect(Object.keys(sync)).toEqual(expect.arrayContaining([
			"createWitness",
			"difference",
			"filed",
			"job",
			"roster",
			"unlimited"
		]));

	});

	it("offers what a module extending the support to a kind of source builds on, and nothing else", async () => {

		expect(Object.keys(sync).sort()).toEqual([
			"Memory",
			"allowance",
			"assess",
			"attempted",
			"createWitness",
			"day",
			"delist",
			"difference",
			"directory",
			"entered",
			"filed",
			"job",
			"listing",
			"recall",
			"record",
			"roster",
			"standing",
			"stated",
			"terms",
			"unlimited"
		]);

	});
});

describe("directory", () => {

	it("states nothing but its identifier, as the records form no dataset of the hub", async () => {
		expect(directory).toEqual({ id: resolve(base, "/pages/") });
	});

});

describe("filed()", () => {

	it("files the entries of a pipe under the record directory", async () => {
		expect(filed("/units/test")).toBe(resolve(base, "/pages/units/test"));
	});

	it("files a pipe named with or without its leading slash under the same source", async () => {
		expect(filed("/units/test")).toBe(filed("units/test"));
	});

});

describe("entered()", () => {

	it("names the record of an entry under its source, one per name", async () => {

		expect(entered(source, "unit-1")).toMatch(new RegExp(`^${source}/\\w+$`));
		expect(entered(source, "unit-1")).toBe(entered(source, "unit-1"));
		expect(entered(source, "unit-1")).not.toBe(entered(source, "unit-2"));

	});

});

describe("Memories()", () => {

	it("assembles", async () => {
		expect(() => Memories()).not.toThrow();
	});

	it("extends no dataset", async () => {
		expect(Memories().parents).toEqual([]);
	});

	it("lists the records", async () => {
		expect(Object.keys(Memories().members)).toEqual(["id", "resources"]);
	});

});

describe("Memory()", () => {

	it("assembles", async () => {
		expect(() => Memory()).not.toThrow();
	});

	it("states no dataset membership and no label", async () => {
		expect(Object.keys(Memory().members)).toEqual([
			"id", "source", "digest", "tried", "succeeded", "changes", "failures"
		]);
	});

	describe("records already stored", () => {

		// records written before entries other than pages were kept must keep reading: class and terms are frozen

		const { source, digest, tried, succeeded, changes, failures } = Memory().members;

		it("keeps the class", async () => {
			expect(Memory().class).toBe(ec2u.Page);
		});

		it("keeps the predicates", async () => {
			expect([source.forward, digest.forward, tried.forward, succeeded.forward, changes.forward, failures.forward])
				.toEqual([ec2u.source, ec2u.digest, ec2u.fetched, ec2u.crawled, resolve(base, "terms#changes"), resolve(base, "terms#failures")]);
		});

		it("keeps the value types", async () => {
			expect([source.range.shape, digest.range.shape, tried.range.shape, succeeded.range.shape])
				.toEqual([iri, string, date, date]);
		});

		it("keeps the cardinalities", async () => {
			expect([source.range, digest.range, tried.range, succeeded.range].map(({ minCount, maxCount }) => [
				minCount, maxCount
			])).toEqual([[1, 1], [undefined, 1], [undefined, 1], [undefined, 1]]); // a record of failures alone has no key
		});

	});

});

describe("Spending()", () => {

	it("assembles", async () => {
		expect(() => Spending()).not.toThrow();
	});

	it("states the day and the count alone, in the hub vocabulary", async () => {

		const { id, ...properties } = Spending().members;

		expect(Object.entries(properties).map(([name, { forward }]) => [name, forward]))
			.toEqual([["day", resolve(base, "terms#day")], ["spent", resolve(base, "terms#spent")]]);

	});

});
