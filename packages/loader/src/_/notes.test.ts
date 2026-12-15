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
import { parseNotes } from "./notes.js";


describe("parseNotes()", () => {

	const notes = [
		"---",
		"title: Units / Poitiers / RNSR",
		"summary: Discovery pipeline reading the RNSR register",
		"status: planned",
		"---",
		"",
		"# 2026-12-11 – RNSR Register",
		"",
		"Units are read from the register.",
		"",
		"[rnsr]: https://example.org/?a=1",
		""
	].join("\n");

	it("should take the label and the title from the title", () => {
		expect(parseNotes(notes)).toMatchObject({
			label: "Units / Poitiers / RNSR",
			title: { en: "Units / Poitiers / RNSR" }
		});
	});

	it("should take the comment from the summary", () => {
		expect(parseNotes(notes).comment).toEqual({ en: "Discovery pipeline reading the RNSR register" });
	});

	it("should take the description from the body, trimmed", () => {
		expect(parseNotes(notes).description).toEqual({
			en: "# 2026-12-11 – RNSR Register\n\nUnits are read from the register.\n\n"
				+"[rnsr]: https://example.org/?a=1"
		});
	});

	it("should keep colons within values", () => {
		expect(parseNotes("---\ntitle: T\nsummary: Reads: the register\n---\nBody").comment)
			.toEqual({ en: "Reads: the register" });
	});

	it("should join a summary continued on indented lines", () => {
		const notes = "---\ntitle: T\nsummary: Reads the register\n  of research units\n\tof Poitiers\nstatus: active\n---\nBody";

		expect(parseNotes(notes).comment)
			.toEqual({ en: "Reads the register of research units of Poitiers" });
	});

	it("should accept CRLF line endings", () => {
		expect(parseNotes("---\r\ntitle: Title\r\nsummary: Summary\r\n---\r\nBody\r\n")).toEqual({
			label: "Title",
			title: { en: "Title" },
			comment: { en: "Summary" },
			description: { en: "Body" }
		});
	});

	it("should reject notes with no front matter", () => {
		expect(() => parseNotes("# Notes\n\nBody")).toThrow();
	});

	it("should reject notes with no title", () => {
		expect(() => parseNotes("---\nsummary: Summary\n---\nBody")).toThrow();
	});

	it("should reject notes with no summary", () => {
		expect(() => parseNotes("---\ntitle: Notes\n---\nBody")).toThrow();
	});

});
