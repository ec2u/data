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
import { hours, normalize } from "./temporal.js";


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

describe("hours", () => {

	it("states a whole amount as hours", async () => {
		expect(hours(40)).toBe("PT40H");
	});

	it("rounds a fractional amount to the hour", async () => {
		expect(hours(187.5)).toBe("PT188H");
		expect(hours(121.5)).toBe("PT122H");
		expect(hours(213.33)).toBe("PT213H");
	});

	it("states a positive amount as at least one hour", async () => {
		expect(hours(0.4)).toBe("PT1H");
		expect(hours(0.1)).toBe("PT1H");
	});

	it("states a zero amount as zero hours", async () => {
		expect(hours(0)).toBe("PT0H");
	});

});


describe("normalize", () => {

	describe("canonical", () => {

		it("carries whole years out of the months", async () => {
			expect(normalize("P24M")).toBe("P2Y");
			expect(normalize("P60M")).toBe("P5Y");
		});

		it("states the months left over beside the years", async () => {
			expect(normalize("P18M")).toBe("P1Y6M");
			expect(normalize("P42M")).toBe("P3Y6M");
		});

		it("leaves months below a year alone", async () => {
			expect(normalize("P6M")).toBe("P6M");
			expect(normalize("P1M")).toBe("P1M");
		});

		it("leaves whole years alone", async () => {
			expect(normalize("P1Y")).toBe("P1Y");
			expect(normalize("P3Y")).toBe("P3Y");
		});

		it("carries whole days out of the hours", async () => {
			expect(normalize("PT1380H")).toBe("P57DT12H");
			expect(normalize("PT48H")).toBe("P2D");
		});

		it("keeps days apart from months", async () => {
			expect(normalize("P180D")).toBe("P180D");
			expect(normalize("P365D")).toBe("P365D");
			expect(normalize("P30D")).toBe("P30D");
		});

		it("states a zero span as zero seconds", async () => {
			expect(normalize("P0D")).toBe("PT0S");
			expect(normalize("PT0H")).toBe("PT0S");
			expect(normalize("P0Y0M0DT0H0M0S")).toBe("PT0S");
		});

		it("drops the zero components of a mixed span", async () => {
			expect(normalize("PT200H0M0S")).toBe("P8DT8H");
			expect(normalize("P1Y0M")).toBe("P1Y");
		});

		it("keeps a span of months and days whole", async () => {
			expect(normalize("P1M26D")).toBe("P1M26D");
		});

		it("signs a negative span once", async () => {
			expect(normalize("-P24M")).toBe("-P2Y");
		});

	});

	describe("minimal", () => {

		it("states a span of whole years as years", async () => {
			expect(normalize("P24M", { form: "minimal" })).toBe("P2Y");
			expect(normalize("P1Y", { form: "minimal" })).toBe("P1Y");
		});

		it("states a span of months that is no whole number of years as months", async () => {
			expect(normalize("P18M", { form: "minimal" })).toBe("P18M");
			expect(normalize("P1Y6M", { form: "minimal" })).toBe("P18M");
			expect(normalize("P42M", { form: "minimal" })).toBe("P42M");
			expect(normalize("P6M", { form: "minimal" })).toBe("P6M");
		});

		it("keeps a span stated in days as days", async () => {
			expect(normalize("P180D", { form: "minimal" })).toBe("P180D");
			expect(normalize("P2D", { form: "minimal" })).toBe("P2D");
		});

		it("keeps a span stated in hours as hours, however many days it runs to", async () => {
			expect(normalize("PT48H", { form: "minimal" })).toBe("PT48H");
			expect(normalize("PT360H", { form: "minimal" })).toBe("PT360H");
			expect(normalize("PT1380H", { form: "minimal" })).toBe("PT1380H");
			expect(normalize("PT200H0M0S", { form: "minimal" })).toBe("PT200H");
		});

		it("states a span of days and hours in hours, the unit it runs finer than", async () => {
			expect(normalize("P57DT12H", { form: "minimal" })).toBe("PT1380H");
		});

		it("falls back to the canonical form below the hour", async () => {
			expect(normalize("PT187H30M", { form: "minimal" })).toBe("PT187H30M");
			expect(normalize("PT213H20M", { form: "minimal" })).toBe("PT213H20M");
		});

		it("falls back to the canonical form where months and days are both stated", async () => {
			expect(normalize("P1M26D", { form: "minimal" })).toBe("P1M26D");
		});

		it("states a zero span as zero seconds", async () => {
			expect(normalize("P0D", { form: "minimal" })).toBe("PT0S");
		});

		it("signs a negative span once", async () => {
			expect(normalize("-P24M", { form: "minimal" })).toBe("-P2Y");
		});

	});

	describe("reporting", () => {

		it("rejects a value that is no duration", async () => {
			expect(() => normalize("3 years")).toThrow(RangeError);
			expect(() => normalize("P")).toThrow(RangeError);
			expect(() => normalize("")).toThrow(RangeError);
		});

	});

});
