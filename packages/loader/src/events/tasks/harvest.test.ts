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

import type { Optional } from "@grafctory/core";
import type { Markdown } from "@grafctory/core/strings";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { bind, executor } from "@grafctory/gear";
import { createFetch, type Fetch } from "@grafctory/http";
import { describe, expect, it } from "vitest";
import type { Failure } from "../../pages/failure.js";
import { Embedded } from "../../pages/render.js";
import { harvest } from "./harvest.js";


function page(...scripts: readonly string[]): string {
	return `<html lang="es"><head><title>Page</title>${
		scripts.map(script => `<script type="application/ld+json">${script}</script>`).join("")
	}</head><body><script>var SYM = {};</script></body></html>`;
}


describe("harvest()", () => {

	const unreachable = "https://unreachable.example.com/event";
	const reachable = "https://reachable.example.com/event";

	const concert = page(JSON.stringify({
		"@type": "Event",
		name: "Concert",
		description: "A concert.",
		url: reachable
	}));

	/**
	 * Fetches the pages of `reachable`, failing to connect to `unreachable` as a client does to a host not answering.
	 */
	const client: Fetch = async input => {

		const url = input instanceof Request ? input.url : String(input);

		return url.startsWith(unreachable)
			? Promise.reject(new TypeError("fetch failed", { cause: Object.assign(new Error(), { code: "ETIMEDOUT" }) }))
			: new Response(concert, { headers: { "Content-Type": "text/html" } });

	};

	/**
	 * Harvests a single page serving `page`.
	 */
	async function render(page: string): Promise<Optional<Markdown | Failure>> {

		const [document] = await executor(bind(createFetch, () => async () => new Response(page, {
			headers: { "Content-Type": "text/html" }
		})))(() =>
			pipe((items([reachable]))(harvest())(toArray()))
		);

		return document;

	}


	it("reports a page failing to be retrieved, reading the pages after it", async () => {

		const harvested = await executor(bind(createFetch, () => client))(() =>
			pipe((items([unreachable, reachable]))(harvest())(toArray()))
		);

		expect(harvested).toEqual([
			{ outcome: "unavailable", reason: expect.stringContaining("ETIMEDOUT") },
			expect.stringContaining("Concert")
		]);

	});

	it("reports a page the source no longer has as missing, never reading its error page as content", async () => {

		const harvested = await executor(bind(createFetch, () => async () => new Response(concert, {
			status: 404,
			statusText: "Not Found",
			headers: { "Content-Type": "text/html" }
		})))(() =>
			pipe((items([reachable]))(harvest())(toArray()))
		);

		expect(harvested).toEqual([{ outcome: "missing", status: 404, reason: "Not Found" }]);

	});


	describe("noise", () => {

		it("decodes e-mail addresses obfuscated by Cloudflare in the main content", async () => {

			const document = await render(`<html><body><main><p>Contact: `
				+`<a href="/cdn-cgi/l/email-protection#42232e322a2302273a232f322e276c212d2f">`
				+`<span class="__cf_email__" data-cfemail="7a1b160a121b3a1f021b170a161f54191517">[email&#160;protected]</span>`
				+`</a></p></main></body></html>`
			);

			expect(document).toContain("[alpha@example.com](mailto:alpha@example.com)");

		});

		describe("image cache busters", () => {

			function photo(src: string): string {
				return `<html><body><main><h1>Seminar</h1><img alt="Staff photo" src="${src}"></main></body></html>`;
			}

			it("drops the version a known site rotates on image addresses", async () => {

				const document = await render(photo(
					"https://www.umu.se/contentassets/0be7/Profilbild.jpg?v=64322406&amp;width=80&amp;quality=90"
				));

				expect(document).toContain("https://www.umu.se/contentassets/0be7/Profilbild.jpg?width=80&quality=90");
				expect(document).not.toContain("v=64322406");

			});

			it("yields the same document whatever version a known site states", async () => {

				expect(await render(photo("https://www.umu.se/contentassets/0be7/Profilbild.jpg?v=64322406")))
					.toEqual(await render(photo("https://www.umu.se/contentassets/0be7/Profilbild.jpg?v=50160992")));

			});

			it("keeps the version on image addresses of other sites", async () => {

				expect(await render(photo("https://example.org/photo.jpg?v=64322406")))
					.toContain("https://example.org/photo.jpg?v=64322406");

			});

		});

		describe("embedded assets", () => {

			function photo(src: string): string {
				return `<html><body><main><h1>Seminar</h1><p>Before <img alt="Group photo" src="${src}"> after</p></main></body></html>`;
			}

			it("reduces an image embedded beyond the limit to a placeholder, keeping it in place", async () => {

				const document = await render(photo(`data:image/jpeg;base64,${"A".repeat(Embedded)}`));

				expect(document).toContain("Before ![Group photo](data:,) after");
				expect(document).not.toContain("AAAA");

			});

			it("keeps an image embedded within the limit as stated", async () => {

				const src = `data:image/png;base64,${"A".repeat(Embedded - "data:image/png;base64,".length)}`;

				expect(await render(photo(src))).toContain(`![Group photo](${src})`);

			});

		});

	});


	describe("structured data", () => {

		it("renders an embedded schema.org event as a document", async () => {

			const document = await render(page(JSON.stringify({
				"@context": "https://schema.org",
				"@type": "Event",
				name: "Curso de \"cocina\"",
				description: "Aprende nociones básicas de cocina.\n\nInscripción abierta.",
				url: "https://eventum.usal.es/160908/detail/curso.html",
				startDate: "2026-11-07T10:00:00+01:00",
				endDate: "2026-11-28T14:00:00+01:00",
				eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
				location: {
					"@type": "Place",
					name: "Escuela Municipal de Hostelería",
					address: {
						"@type": "PostalAddress",
						addressLocality: "Santa Marta de Tormes",
						addressCountry: "España"
					}
				},
				image: ["https://eventum.usal.es/_files/header.jpg"]
			})));

			expect(document).toMatch(/^---\ntitle: "Curso de \\"cocina\\""\nurl: "https:\/\/eventum\.usal\.es\/160908\/detail\/curso\.html"\n---\n/);
			expect(document).toContain("# Curso de \"cocina\"");
			expect(document).toContain("Aprende nociones básicas de cocina.\n\nInscripción abierta.");
			expect(document).toContain("- Start: 2026-11-07T10:00:00+01:00");
			expect(document).toContain("- End: 2026-11-28T14:00:00+01:00");
			expect(document).toContain("- Attendance: https://schema.org/OfflineEventAttendanceMode");
			expect(document).toContain("- Location: Escuela Municipal de Hostelería, Santa Marta de Tormes, España");
			expect(document).toContain("- Image: https://eventum.usal.es/_files/header.jpg");

		});

		it("leaves out the facts an event does not state", async () => {

			const document = await render(page(JSON.stringify({
				"@type": "Event",
				name: "Seminar",
				description: "A seminar.",
				url: "https://example.org/seminar",
				startDate: "2026-11-07"
			})));

			expect(document).toContain("- Start: 2026-11-07");
			expect(document).not.toContain("- End:");
			expect(document).not.toContain("- Attendance:");
			expect(document).not.toContain("- Location:");
			expect(document).not.toContain("- Image:");

		});

		it("renders a place address stated as text", async () => {

			const document = await render(page(JSON.stringify({
				"@type": "Event",
				name: "Seminar",
				description: "A seminar.",
				url: "https://example.org/seminar",
				location: { "@type": "Place", name: "Aula Magna", address: "Strada Nuova 65, Pavia" }
			})));

			expect(document).toContain("- Location: Aula Magna, Strada Nuova 65, Pavia");

		});

		it.each([
			{ image: { "@type": "ImageObject", url: "https://example.org/seminar.jpg" } },
			{
				image: [{
					"@type": "ImageObject",
					url: "https://example.org/seminar.jpg"
				}, "https://example.org/other.jpg"]
			}
		])("renders an image stated as a schema.org ImageObject %j", async fact => {

			expect(await render(page(JSON.stringify({
				"@type": "Event",
				name: "Seminar",
				description: "A seminar.",
				url: "https://example.org/seminar",
				...fact
			})))).toContain("- Image: https://example.org/seminar.jpg");

		});

		it.each([
			{ startDate: 20261107 },
			{ endDate: true },
			{ eventAttendanceMode: ["offline"] },
			{ location: "Aula Magna" },
			{ location: { name: 1 } },
			{ location: { address: { addressLocality: 1 } } },
			{ image: { "@type": "ImageObject" } },
			{ image: [{ "@type": "ImageObject", url: 1 }] },
			{ image: [1] }
		])("rejects an event stating a malformed fact %j", async fact => {

			expect(await render(page(JSON.stringify({
				"@type": "Event",
				name: "Seminar",
				description: "A seminar.",
				url: "https://example.org/seminar",
				...fact
			})))).toBeUndefined();

		});

		it("skips blocks describing no event", async () => {

			expect(await render(page(
				JSON.stringify({ "@type": "Organization", name: "Universidad de Salamanca" }),
				"{ not json",
				JSON.stringify({
					"@type": "Event",
					name: "Kept",
					description: "Kept.",
					url: "https://example.org/kept"
				})
			))).toContain("# Kept");

		});

		it("renders only the first of several embedded events", async () => {

			const document = await render(page(
				JSON.stringify({
					"@type": "Event",
					name: "First",
					description: "First.",
					url: "https://example.org/first"
				}),
				JSON.stringify({
					"@type": "Event",
					name: "Second",
					description: "Second.",
					url: "https://example.org/second"
				})
			));

			expect(document).toContain("# First");
			expect(document).not.toContain("Second");

		});

		it("renders nothing for a page embedding no event", async () => {

			expect(await render(page())).toBeUndefined();

		});

	});

});
