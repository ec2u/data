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

import { describe, expect, it } from "vitest";
import { matches } from "./index.js";


describe("matches()", () => {

	describe("with missing values", () => {

		it("should match two missing values", async () => {
			expect(matches(undefined, undefined)).toBeTruthy();
		});

		it.each([
			["first", undefined, { name: "unit" }],
			["second", { name: "unit" }, undefined]
		])("should not match a value missing as %s against a present one", async (_, x, y) => {
			expect(matches(x, y)).toBeFalsy();
		});

		it("should not match null against a missing value", async () => {
			expect(matches(null, undefined)).toBeFalsy();
		});

	});

	describe("with present values", () => {

		it.each([
			["null", null, null],
			["booleans", true, true],
			["numbers", 1, 1],
			["strings", "unit", "unit"]
		])("should match equal %s", async (_, x, y) => {
			expect(matches(x, y)).toBeTruthy();
		});

		it.each([
			["booleans", true, false],
			["numbers", 1, 2],
			["strings", "unit", "team"],
			["types", 1, "1"]
		])("should not match different %s", async (_, x, y) => {
			expect(matches(x, y)).toBeFalsy();
		});

		it("should match objects whatever the order of their members", async () => {
			expect(matches(
				{ name: "unit", code: 1, parent: { name: "team", code: 2 } },
				{ parent: { code: 2, name: "team" }, code: 1, name: "unit" }
			)).toBeTruthy();
		});

		it("should not match objects with different members", async () => {
			expect(matches({ name: "unit", code: 1 }, { name: "unit", code: 2 })).toBeFalsy();
			expect(matches({ name: "unit" }, { name: "unit", code: 1 })).toBeFalsy();
		});

		it("should match arrays with the same items in the same order", async () => {
			expect(matches([1, "unit", { code: 1 }], [1, "unit", { code: 1 }])).toBeTruthy();
		});

		it("should not match arrays with the same items in a different order", async () => {
			expect(matches([1, 2, 3], [3, 2, 1])).toBeFalsy();
		});

	});

	describe("with values stored alike", () => {

		it.each([
			["negative zero and zero", -0, 0],
			["non-finite numbers and null", Number.NaN, null]
		])("should match %s", async (_, x, y) => {
			expect(matches(x, y)).toBeTruthy();
		});

	});

});
