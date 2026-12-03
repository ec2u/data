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

import { describe, expect, it } from "vitest";
import { budget, type Limits } from "./budget.js";


const limits: Limits = {
	reserve: 1024,
	density: 3/4,
	ceiling: 24576
};


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

describe("budget", () => {

	it("grants the reserve alone to a call given nothing", async () => {
		expect(budget(limits, [])).toBe(1024);
	});

	it("grants the reserve alone to a call given only empty texts", async () => {
		expect(budget(limits, ["", ""])).toBe(1024);
	});

	it("ignores the texts a call states nothing for", async () => {
		expect(budget(limits, [undefined, "x".repeat(100), undefined])).toBe(budget(limits, ["x".repeat(100)]));
	});

	it("grants the reserve plus a share of the input", async () => {
		expect(budget(limits, ["x".repeat(1000)])).toBe(1024+750);
	});

	it("sums the texts a call is given", async () => {
		expect(budget(limits, ["x".repeat(400), "x".repeat(600)])).toBe(1024+750);
	});

	it("rounds a fractional share up, so no character goes unbudgeted", async () => {
		expect(budget(limits, ["x".repeat(3)])).toBe(1024+3);
	});

	it("holds the budget at the ceiling, whatever the input", async () => {
		expect(budget(limits, ["x".repeat(1000000)])).toBe(24576);
	});

	it("grants the ceiling exactly where the input reaches it", async () => {
		expect(budget(limits, ["x".repeat((24576-1024)/(3/4))])).toBe(24576);
	});

	it("covers the longest entry each affected source serves today", async () => {

		const sources = [ // characters, as measured in the store on 2026-11-30
			35944, // units, a research group description
			33079, // offerings, the translated texts of a course
			32127, // events, an event description
			2154 //  documents, a title and description
		];

		sources.forEach(source => {
			expect(budget(limits, ["x".repeat(source)])).toBeGreaterThanOrEqual(Math.ceil(0.651*source));
		});

	});

	it("refuses limits whose ceiling falls below its reserve", async () => {
		expect(() => budget({ reserve: 2048, density: 3/4, ceiling: 1024 }, [])).toThrow(RangeError);
	});

});
