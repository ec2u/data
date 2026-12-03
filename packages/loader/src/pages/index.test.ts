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
import { Page, pages, Pages } from "./index.js";


describe("pages", () => {

	it("states nothing but its identifier, as the records form no dataset of the hub", async () => {
		expect(pages).toEqual({ id: resolve(base, "/pages/") });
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
		expect(Object.keys(Page().members)).toEqual(["id", "source", "digest", "fetched", "crawled"]);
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
			])).toEqual([[1, 1], [1, 1], [undefined, 1], [undefined, 1]]);
		});

	});

});
