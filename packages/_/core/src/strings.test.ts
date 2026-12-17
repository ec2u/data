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
import { body, frontmatter } from "./strings.js";


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

describe("frontmatter()", () => {

	it("reads the declared values", async () => {
		expect(frontmatter("---\ntitle: Title\nsummary: Summary\n---\nBody")).toEqual({
			title: "Title",
			summary: "Summary"
		});
	});

	it("keeps colons within values", async () => {
		expect(frontmatter("---\nsummary: Reads: the register\n---\n")).toEqual({ summary: "Reads: the register" });
	});

	it("joins values continued on indented lines", async () => {
		expect(frontmatter("---\nsummary: Reads the register\n  of research units\n\tof Poitiers\nstatus: active\n---\n"))
			.toEqual({ summary: "Reads the register of research units of Poitiers", status: "active" });
	});

	it("folds runs of whitespace and trims values", async () => {
		expect(frontmatter("---\ntitle:   A   spaced \t title  \n---\n")).toEqual({ title: "A spaced title" });
	});

	it("reads empty values", async () => {
		expect(frontmatter("---\ntitle:\n---\n")).toEqual({ title: "" });
	});

	it("takes the last value of a repeated key", async () => {
		expect(frontmatter("---\ntitle: First\ntitle: Last\n---\n")).toEqual({ title: "Last" });
	});

	it("ignores lines declaring no key", async () => {
		expect(frontmatter("---\n# comment\n\ntitle: Title\n---\n")).toEqual({ title: "Title" });
	});

	it("accepts blank lines before the front matter", async () => {
		expect(frontmatter("\n  \n---\ntitle: Title\n---\n")).toEqual({ title: "Title" });
	});

	it("accepts fences with trailing whitespace", async () => {
		expect(frontmatter("--- \ntitle: Title\n---\t\nBody")).toEqual({ title: "Title" });
	});

	it("accepts a document ending at the closing fence", async () => {
		expect(frontmatter("---\ntitle: Title\n---")).toEqual({ title: "Title" });
	});

	it("accepts CRLF and CR line terminators", async () => {
		expect(frontmatter("---\r\ntitle: Title\r\nsummary: Long\r  summary\r\n---\r\n")).toEqual({
			title: "Title",
			summary: "Long summary"
		});
	});

	it("reads nothing from an empty front matter", async () => {
		expect(frontmatter("---\n---\nBody")).toEqual({});
	});

	it("reads nothing from a document with no front matter", async () => {
		expect(frontmatter("# Title\n\ntitle: Body")).toEqual({});
	});

	it("reads nothing from an unclosed fence", async () => {
		expect(frontmatter("---\ntitle: Title\n\nBody")).toEqual({});
	});

	it("reads nothing from a fence not opening the document", async () => {
		expect(frontmatter("Intro\n---\ntitle: Title\n---\n")).toEqual({});
	});

	it("returns immutable values", async () => {
		expect(Object.isFrozen(frontmatter("---\ntitle: Title\n---\n"))).toBe(true);
	});

});

describe("body()", () => {

	it("returns the content following the front matter, trimmed", async () => {
		expect(body("---\ntitle: Title\n---\n\n# Heading\n\nText.\n\n[ref]: https://example.org/?a=1\n"))
			.toBe("# Heading\n\nText.\n\n[ref]: https://example.org/?a=1");
	});

	it("returns the whole trimmed document if it has no front matter", async () => {
		expect(body("\n# Heading\n\nText.\n")).toBe("# Heading\n\nText.");
	});

	it("returns the whole trimmed document if its fence is unclosed", async () => {
		expect(body("---\ntitle: Title\n\nText.")).toBe("---\ntitle: Title\n\nText.");
	});

	it("keeps thematic breaks following the front matter", async () => {
		expect(body("---\ntitle: Title\n---\nAbove\n\n---\n\nBelow")).toBe("Above\n\n---\n\nBelow");
	});

	it("returns an empty string if nothing follows the front matter", async () => {
		expect(body("---\ntitle: Title\n---\n\n")).toBe("");
	});

	it("normalises CRLF and CR line terminators", async () => {
		expect(body("---\r\ntitle: Title\r\n---\r\nOne\r\n\rTwo\r\n")).toBe("One\n\nTwo");
	});

});
