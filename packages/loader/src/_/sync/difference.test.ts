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
import { difference } from "./difference.js";


describe("difference()", () => {

	it("states the lines found in one reading only", async () => {
		expect(difference("# Title\nold line\nshared", "# Title\nshared\nnew line")).toBe("- old line\n+ new line");
	});

	it("states nothing for equal readings", async () => {
		expect(difference("a\nb", "a\nb")).toBe("");
	});

	it("states a line once for each time one reading states it more than the other", async () => {
		expect(difference("a\na\na\nb", "a\nb\nb")).toBe("- a\n- a\n+ b");
	});

	it("states the lines both readings state at different places", async () => {
		expect(difference("a\nb\nc\nd", "a\nc\nb\nd")).toBe("~ c\n~ b");
	});

	it("states moved lines after those found in one reading only", async () => {
		expect(difference("a\nold\nb", "b\nnew\na")).toBe("- old\n+ new\n~ b\n~ a");
	});

	it("cuts long sides and long lines short", async () => {

		const lines = Array.from({ length: 25 }, (_, index) => `${index} ${"x".repeat(300)}`).join("\n");
		const stated = difference(lines, "").split("\n");

		expect(stated).toHaveLength(21+1); // 20 lines, the count of those left out, and the one empty line added
		expect(stated[0]).toHaveLength(2+200);
		expect(stated[20]).toBe("- … 5 more");

	});

});
