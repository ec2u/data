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
import { findAll, textContent } from "domutils";
import { describe, expect, it } from "vitest";
import { unbust, unfeed, unshuffle } from "./noise.js";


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


describe("unbust", () => {

	it("drops the version a known site rotates on image addresses", async () => {

		expect(sources(unbust(await page(
			"https://www.umu.se/contentassets/97ee/vetenskapsradet_logo_sv.png?v=%E2%88%92691816618&width=150&quality=90"
		)))).toEqual([
			"https://www.umu.se/contentassets/97ee/vetenskapsradet_logo_sv.png?width=150&quality=90"
		]);

	});

	it("yields the same addresses whatever version a known site states", async () => {

		expect(sources(unbust(await page("https://www.umu.se/contentassets/97ee/logo.png?v=1441280997"))))
			.toEqual(sources(unbust(await page("https://www.umu.se/contentassets/97ee/logo.png?v=%E2%88%92468651020"))));

	});

	it("drops the version on relative image addresses of a page of a known site", async () => {

		expect(sources(unbust(await page(
			"/contentassets/97ee/vetenskapsradet_logo_sv.png?v=%E2%88%921421630791&width=150&quality=90",
			"https://www.umu.se/forskning/grupper/air/"
		)))).toEqual([
			"https://www.umu.se/contentassets/97ee/vetenskapsradet_logo_sv.png?width=150&quality=90"
		]);

	});

	it("keeps the version on relative image addresses of a page of another site", async () => {

		expect(sources(unbust(await page("/photo.jpg?v=64322406", "https://example.org/a/"))))
			.toEqual(["/photo.jpg?v=64322406"]);

	});

	it("keeps the version on image addresses of other sites", async () => {

		expect(sources(unbust(await page("https://example.org/photo.jpg?v=64322406"))))
			.toEqual(["https://example.org/photo.jpg?v=64322406"]);

	});

	it("leaves the input tree as it stands", async () => {

		const tree = await page("https://www.umu.se/contentassets/97ee/logo.png?v=1441280997");

		unbust(tree);

		expect(sources(tree)).toEqual(["https://www.umu.se/contentassets/97ee/logo.png?v=1441280997"]);

	});

});


describe("unfeed", () => {

	const group = "https://www.umu.se/forskning/grupper/air/";

	async function read(body: string, base: string = group): Promise<AnyNode> {

		const [tree] = await pipe(
			(items([`<html><body><main><h1>Group</h1>${body}</main></body></html>`]))
			(html(base))
			(toArray())
		);

		return tree ?? expect.unreachable("parsed no page");

	}

	function text(tree: AnyNode): string {
		return textContent(tree).replace(/\s+/g, " ").trim();
	}

	function links(tree: AnyNode): readonly string[] {
		return findAll((element: Element) => element.name === "a", [tree]).map(link => link.attribs["href"] ?? "");
	}

	function list(title: string): string {
		return `<div class="block generelltlistblock"><h2>News</h2><div class="item nyhetsitem">
			<a class="Title" href="https://www.umu.se/nyheter/${title}_1/">${title}</a></div></div>`;
	}

	function teaser(title: string): string {
		return `<div class="block standardsidapuff"><a href="/nyheter/${title}_1/">${title}</a></div>`;
	}

	function overview(department: string): string {
		return `<div class="programmeOverview"><a href="${department}">Clinicum Betula</a></div>`;
	}


	it("yields the same page whatever news the site lists on it", async () => {

		expect(text(unfeed(await read(`<p>About</p>${list("first")}`))))
			.toBe(text(unfeed(await read(`<p>About</p>${list("second")}`))));

	});

	it("yields the same page whatever news the site teases on it", async () => {

		expect(text(unfeed(await read(`<p>About</p>${teaser("first")}`))))
			.toBe(text(unfeed(await read(`<p>About</p>${teaser("second")}`))));

	});

	it("yields the same page whichever address the site states a department of a group under", async () => {

		expect(links(unfeed(await read(overview("https://www.umu.se/en/clinicum-betula/")))))
			.toEqual(links(unfeed(await read(overview("https://www.umu.se/clinicum-betula/")))));

	});

	it("yields the same page whichever address the site links a news item under", async () => {

		expect(links(unfeed(await read(`<p><a href="https://www.umu.se/en/news/item_1/">More</a></p>`))))
			.toEqual(links(unfeed(await read(`<p><a href="https://www.umu.se/nyheter/item_1/">More</a></p>`))));

	});

	it("yields the same page when the site links a news item relative to it", async () => {

		expect(links(unfeed(await read(`<p><a href="/en/news/item_1/">More</a></p>`))))
			.toEqual(["https://www.umu.se/nyheter/item_1/"]);

	});

	it("keeps lists of anything but news", async () => {

		const groups = `<div class="block generelltlistblock"><h2>Groups</h2><a href="/forskning/grupper/x/">X</a></div>`;

		expect(text(unfeed(await read(groups)))).toBe("GroupGroupsX");

	});

	it("keeps the links of English pages as they stand", async () => {

		const english = "https://www.umu.se/en/research/groups/air/";

		expect(links(unfeed(await read(overview("https://www.umu.se/en/clinicum-betula/"), english))))
			.toEqual(["https://www.umu.se/en/clinicum-betula/"]);

	});

	it("keeps what a page says beside its feeds", async () => {

		expect(text(unfeed(await read(`<p>About</p>${list("first")}${teaser("second")}`)))).toBe("GroupAbout");

	});

	it("keeps teasers of pages other than news", async () => {

		const puff = `<div class="block standardsidapuff"><a href="/forskning/">Research</a></div>`;

		expect(text(unfeed(await read(puff)))).toBe("GroupResearch");

	});

	it("keeps links to English pages outside the departments of a group", async () => {

		expect(links(unfeed(await read(`<p><a href="https://www.umu.se/en/research/">Research</a></p>`))))
			.toEqual(["https://www.umu.se/en/research/"]);

	});

	it("keeps the pages of other sites as they stand", async () => {

		const body = `${list("first")}${teaser("second")}${overview("https://www.umu.se/en/clinicum-betula/")}`;

		expect(text(unfeed(await read(body, "https://example.org/")))).toBe("GroupNews firstsecondClinicum Betula");
		expect(links(unfeed(await read(body, "https://example.org/")))).toContain("https://www.umu.se/en/clinicum-betula/");

	});

	it("leaves the page it is given as it stands", async () => {

		const tree = await read(list("first"));

		unfeed(tree);

		expect(text(tree)).toBe("GroupNews first");

	});

});

describe("unshuffle", () => {

	const event = "https://agenda.coimbra.pt/event/6xl0m9vrkwjt1m7n";

	async function read(sessions: readonly string[], base: string = event): Promise<AnyNode> {

		const [tree] = await pipe(
			(items([`<html><body><div id="main"><h1>Aurora</h1><div>${
				sessions.map(session => `<div class="text-2xl border-l-4 border-blue-500"><span>${session}</span></div>`).join("")
			}<div class="line-clamp-3">auditório TAGV</div></div><p>A performance.</p></div></body></html>`]))
			(html(base))
			(toArray())
		);

		return tree ?? expect.unreachable("parsed no page");

	}

	function text(tree: AnyNode): string {
		return textContent(tree).replace(/\s+/g, " ").trim();
	}


	it("yields the same page whichever order the site lists the sessions of an event in", async () => {

		expect(text(unshuffle(await read(["22 Jan 2027 21:30", "22 Jan 2027 14:30", "23 Jan 2027 18:00"]))))
			.toBe(text(unshuffle(await read(["23 Jan 2027 18:00", "22 Jan 2027 14:30", "22 Jan 2027 21:30"]))));

	});

	it("keeps every session, and what the page states around them in its place", async () => {

		expect(text(unshuffle(await read(["22 Jan 2027 21:30", "22 Jan 2027 14:30"]))))
			.toBe("Aurora22 Jan 2027 14:3022 Jan 2027 21:30auditório TAGVA performance.");

	});

	it("keeps sessions stated alike", async () => {

		expect(text(unshuffle(await read(["22 Jan 2027 21:30", "22 Jan 2027 14:30", "22 Jan 2027 21:30"]))))
			.toBe("Aurora22 Jan 2027 14:3022 Jan 2027 21:3022 Jan 2027 21:30auditório TAGVA performance.");

	});

	it("keeps the pages of other sites as they stand", async () => {

		expect(text(unshuffle(await read(["22 Jan 2027 21:30", "22 Jan 2027 14:30"], "https://example.org/"))))
			.toBe("Aurora22 Jan 2027 21:3022 Jan 2027 14:30auditório TAGVA performance.");

	});

	it("leaves the page it is given as it stands", async () => {

		const tree = await read(["22 Jan 2027 21:30", "22 Jan 2027 14:30"]);

		unshuffle(tree);

		expect(text(tree)).toBe("Aurora22 Jan 2027 21:3022 Jan 2027 14:30auditório TAGVA performance.");

	});

});
