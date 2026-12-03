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
import { type Probed, report, variations } from "./_probe.js";


const id = "https://data.ec2u.eu/pages/units/test/page";
const url = "https://example.com/page";


/**
 * Creates the readings of a run reading the single page {@link url} as `document`, keyed by its document.
 */
function reading(document: string, extra: Partial<Probed> = {}): ReadonlyMap<string, Probed> {
	return new Map([[id, { name: url, key: document, document, ...extra }]]);
}


describe("report()", () => {

	const stable = reading("same");

	/**
	 * Finds the section of `report` headed by `title`, after the count of its readings.
	 */
	function section(report: string, title: string): string | undefined {
		return report.split("\n\n").find(block => block.split("\n")[0]?.replace(/^\d+ /, "") === title);
	}

	it("counts the readings of each section, stating when there is no earlier probe", async () => {
		expect(report(stable, stable, undefined)).toBe([
			"probe: 1 read",
			"0 reading differently minutes apart",
			"0 reading differently from what the deployed loader kept",
			"0 with a key other than the one the deployed loader recorded, and no kept page to compare",
			"no earlier probe on this workstation"
		].join("\n\n"));
	});

	it("lists a page reading differently minutes apart, with the difference indented under its name", async () => {
		expect(section(report(reading("one"), reading("two"), undefined), "reading differently minutes apart")).toBe(
			`1 reading differently minutes apart\n  ${url}\n    - one\n    + two`
		);
	});

	it("lists a page reading differently from the kept page", async () => {

		const second = reading("now", { kept: { key: "then", document: "then" } });
		const title = "reading differently from what the deployed loader kept";

		expect(section(report(second, second, undefined), title)).toBe(`1 ${title}\n  ${url}\n    - then\n    + now`);

	});

	it("lists a key other than the recorded one only for pages with no kept page, with no difference", async () => {

		const second = new Map<string, Probed>([
			[id, { name: url, key: "now", document: "now", recorded: "then" }],
			[`${id}/kept`, { name: `${url}/kept`, key: "now", recorded: "then", kept: { key: "now", document: "now" } }]
		]);

		const title = "with a key other than the one the deployed loader recorded, and no kept page to compare";

		expect(section(report(second, second, undefined), title)).toBe(`1 ${title}\n  ${url}`);

	});

	it("lists a page reading differently from the last probe on this workstation", async () => {

		const stated = report(stable, stable, reading("earlier"));

		expect(section(stated, "reading differently from the last probe on this workstation")).toBe(
			`1 reading differently from the last probe on this workstation\n  ${url}\n    - earlier\n    + same`
		);
		expect(stated).not.toContain("no earlier probe");

	});

});

describe("variations()", () => {

	it("names the readings whose key differs, with the lines found in one document only", async () => {
		expect(variations(reading("one\nkept"), reading("two\nkept"))).toEqual([
			{ name: url, difference: "- one\n+ two" }
		]);
	});

	it("leaves out readings with the same key, whatever their documents", async () => {
		expect(variations(reading("one", { key: "key" }), reading("two", { key: "key" }))).toEqual([]);
	});

	it("leaves out readings with no earlier counterpart", async () => {
		expect(variations(new Map(), reading("one"))).toEqual([]);
	});

	it("states no difference where either reading has no document", async () => {

		const entry = new Map([[id, { name: "unit-1", key: "two" }]]);

		expect(variations(new Map([[id, { key: "one" }]]), reading("two"))).toEqual([{ name: url }]);
		expect(variations(reading("one"), entry)).toEqual([{ name: "unit-1" }]);

	});

});
