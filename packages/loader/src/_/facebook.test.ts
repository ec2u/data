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

import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { html } from "@grafctory/mime-xml";
import { type AnyNode, type Element } from "domhandler";
import { findAll } from "domutils";
import { describe, expect, it } from "vitest";
import { unsign } from "./facebook.js";


async function page(src: string, base?: string): Promise<AnyNode> {

	const [tree] = await pipe(
		(items([`<html><body><main><h1>Group</h1><img alt="Funder" src="${src}"></main></body></html>`]))
		(html(base))
		(toArray())
	);

	return tree ?? expect.unreachable("parsed no page");

}

function sources(tree: AnyNode): readonly string[] {
	return findAll((element: Element) => element.name === "img", [tree]).map(image => image.attribs["src"] ?? "");
}


describe("unsign", () => {

	const image = "https://scontent-arn2-1.xx.fbcdn.net/v/t39.30808-1/901265795_n.avif";

	it("yields the same addresses whatever signature the host states", async () => {

		expect(sources(unsign(await page(`${image}?stp=c0.0.578.578a&amp;oh=00_AfA&amp;oe=6934A1B2`))))
			.toEqual(sources(unsign(await page(`${image}?stp=c0.0.578.578a&amp;oh=00_AfB&amp;oe=6935F3C4`))));

	});

	it("drops the whole query of a signed image address", async () => {

		expect(sources(unsign(await page(`${image}?oh=00_AfA&amp;oe=6934A1B2`)))).toEqual([image]);

	});

});
