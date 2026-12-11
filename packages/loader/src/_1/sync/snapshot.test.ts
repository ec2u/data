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
import { pack, replay, snapshot, unpack } from "./snapshot.js";


const url = "https://example.com/page";


describe("snapshot()", () => {

	it("keeps the bytes and the media type the page was served with", async () => {

		const bytes = new Uint8Array([0x3c, 0x70, 0x3e, 0xe8, 0x3c, 0x2f, 0x70, 0x3e]); // <p>è</p> in ISO-8859-1

		const taken = await snapshot(url, new Response(bytes, { headers: { "Content-Type": "text/html; charset=iso-8859-1" } }));

		expect(taken).toEqual({ location: url, media: "text/html; charset=iso-8859-1", body: bytes });

	});

	it("keeps the address the page was served from after redirection", async () => {

		const response = Object.defineProperty(new Response("<p>page</p>"), "url", { value: "https://example.com/moved" });

		expect(await snapshot(url, response)).toMatchObject({ location: "https://example.com/moved" });

	});

	it("states no media type where the source stated none", async () => {

		const response = new Response(new Uint8Array([1]));

		response.headers.delete("Content-Type");

		expect(await snapshot(url, response)).not.toHaveProperty("media");

	});

});

describe("replay()", () => {

	it("serves the page again as it was first served", async () => {

		const taken = await snapshot(url, new Response("<p>page</p>", { headers: { "Content-Type": "text/html" } }));
		const served = replay(taken);

		expect(served.headers.get("Content-Type")).toBe("text/html");
		expect(await served.text()).toBe("<p>page</p>");

	});

	it("states no media type where the snapshot states none", async () => {
		expect(replay({ location: url, body: new Uint8Array([1]) }).headers.get("Content-Type")).toBeNull();
	});

});

describe("pack()", () => {

	it("stores a repetitive page in less room than it takes", async () => {

		const body = new Uint8Array(new TextEncoder().encode("<li><a href=\"/page\">A page</a></li>".repeat(1000)));

		expect(pack(body).length).toBeLessThan(body.length/10);

	});

});

describe("unpack()", () => {

	it("restores a packed body byte for byte", async () => {

		const body = new Uint8Array(Array.from({ length: 4096 }, (_, index) => index%251));

		expect(unpack(pack(body))).toEqual(body);

	});

	it("rejects content that is no packed body", async () => {
		expect(() => unpack("not a packed body")).toThrow(Error);
	});

});
