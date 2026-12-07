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
import { main } from "./clean.js";
import { restore } from "./v1/crawl/read.js";


const url = "https://example.com/page";


describe("main()", () => {

	async function clean(html: string, location = url) {
		return restore(main(), { location, body: new TextEncoder().encode(html) });
	}

	it("reads the main content of a page, leaving navigation out", async () => {

		const document = await clean("<html><body><nav><a href='/'>Home</a></nav><main><h1>Title</h1><p>Text</p></main></body></html>");

		expect(document).toContain("# Title");
		expect(document).toContain("Text");
		expect(document).not.toContain("Home");

	});

	it("resolves references against the address the page was served from", async () => {

		expect(await clean("<html><body><main><p><a href='other'>Other</a></p></main></body></html>", "https://example.com/dir/page"))
			.toContain("(https://example.com/dir/other)");

	});

});
