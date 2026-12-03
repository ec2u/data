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

import { createStore, type Delta } from "@grafctory/data-store";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { bind, executor } from "@grafctory/gear";
import type { Store } from "@grafctory/keep";
import { configureSync, resetSync } from "@grafctory/tape";
import { describe, expect, it } from "vitest";
import { Page, pages, Request } from "./index.js";
import { type Failed, main, type Read, restore } from "./read.js";
import { pack, type Snapshot } from "./snapshot.js";
import {
	assess,
	delay,
	delist,
	difference,
	pause,
	recall,
	type Stored,
	streak,
	tracker,
	type Verdict
} from "./track.js";
import { createWitness, type Reading, type Witness } from "./witness.js";


const today = "2026-11-24";

const pipeline = "/units/test";
const source = "https://data.ec2u.eu/pages/units/test";
const url = "https://example.com/page";


/**
 * Runs `task` against a stand-in for the store holding the records `stored`, answering both the listing of the records
 * of {@link source} and the retrieval of a single record, with `witness` told about what is read.
 */
async function storing<V>(
	stored: Readonly<Record<string, object>>,
	task: () => Promise<V>,
	witness: Witness = createWitness()
): Promise<V> {

	// ;(cast) a stand-in for the store, answering only the two retrievals the page records take

	const store = {

		lookup: async ({ entry, shape }: { entry: string, shape: () => unknown }) => (shape(), entry === pages.id
				? { id: pages.id, resources: Object.entries(stored).map(([id, record]) => ({ id, ...record })) }
				: { id: entry, ...stored[entry] }
		)

	} as unknown as Store;

	return executor(bind(createStore, () => store), bind(createWitness, () => witness))(task);

}

function state([, , state]: Delta): object {
	return state ?? {};
}


describe("tracker()", () => {

	function served(text: string): Snapshot {
		return {
			location: url,
			media: "text/html; charset=utf-8",
			body: new Uint8Array(new TextEncoder().encode(`<html><body><main><p>${text}</p></main></body></html>`))
		};
	}

	async function page(text: string): Promise<Read> {

		const snapshot = served(text);

		return { url, snapshot, document: await restore(main(), snapshot) ?? "" };

	}

	/**
	 * Creates the full record of a page kept as served with `text`, stating `stored` about its past readings.
	 */
	function recorded(text: string, stored: Stored): object {

		const { body, location, media } = served(text);

		return { ...stored, content: pack(body), location, media };

	}

	/**
	 * Runs `task` against a stand-in for the store holding at most `record` as the record of {@link url}.
	 */
	async function tracking<V>(record: undefined | object, task: () => Promise<V>): Promise<V> {
		return storing(record === undefined ? {} : { [url]: record }, task);
	}

	function track({

		key = ({ document }: Read) => document,
		known,
		force,
		day = today

	}: {

		readonly key?: (page: Read) => string
		readonly known?: ReadonlySet<string> | Promise<ReadonlySet<string>>
		readonly force?: boolean
		readonly day?: string

	} = {}) {
		return tracker<Read>({ source, pipeline, force, clean: main(), key, known, today: day });
	}

	/**
	 * Runs `task`, returning what it resolved to and the messages the tracker logged about {@link pipeline} meanwhile.
	 */
	async function logged<V>(task: () => Promise<V>): Promise<readonly [V, readonly string[]]> {

		const messages: string[] = []; // filled by the capture sink as records are logged

		configureSync({
			reset: true,
			sinks: { capture: ({ message }) => messages.push(message.map(String).join("")) },
			loggers: [
				{ category: ["logtape", "meta"], lowestLevel: "warning", sinks: [] },
				{ category: ["/"], lowestLevel: "trace", sinks: ["capture"] }
			]
		});

		try {

			const value = await task();

			return [value, messages.filter(message => message.includes(`<${pipeline}>`))];

		} finally {

			resetSync();

		}

	}


	describe("held", () => {

		it("counts the records kept, or the keys carried over where they are more", async () => {

			expect(await tracking({ digest: "a" }, () => track({ known: new Set(["a", "b", "c"]) }).held)).toBe(3);
			expect(await tracking({ digest: "a" }, () => track({ known: new Set() }).held)).toBe(1);

		});

		it("counts nothing under force", async () => {
			expect(await tracking({ digest: "a" }, () => track({ force: true, known: new Set(["a"]) }).held)).toBe(0);
		});

	});

	describe("judge()", () => {

		describe("pages never recorded", () => {

			it("names the record of a page whose address carries a query without it", async () => {

				const { deltas: [[id]] } = await tracking(undefined, () => track().judge({
					url: "https://example.org/page.aspx?id=1",
					failure: { outcome: "unavailable", status: 503, reason: "Service Unavailable" }
				}));

				expect(id).toBe("https://example.org/page.aspx%3Fid=1");

			});

			it("hands the page over for extraction, stating nothing yet", async () => {

				const read = await page("first");

				expect(await tracking(undefined, () => track().judge(read))).toEqual({ deltas: [], page: read });

			});

			it("carries over a page whose key is recorded with its entry, extracting nothing", async () => {

				const read = await page("first");

				const judged = await tracking(undefined, () => track({
					known: Promise.resolve(new Set([read.document]))
				}).judge(read));

				expect(judged.page).toBeUndefined();
				expect(judged.deltas.map(state)).toEqual([{
					id: url,
					source,
					digest: read.document,
					changes: 0,
					content: pack(read.snapshot.body),
					size: pack(read.snapshot.body).length,
					location: url,
					media: "text/html; charset=utf-8"
				}]);

			});

		});

		describe("pages reading as recorded", () => {

			it("leaves a complete record alone", async () => {

				const read = await page("same");
				const stored = { digest: read.document, fetched: "2026-11-01", crawled: "2026-11-01", changes: 0, size: 1 };

				expect(await tracking(recorded("same", stored), () => track().judge(read))).toEqual({ deltas: [] });

			});

			it("completes a record kept before pages were", async () => {

				const read = await page("same");
				const stored = { digest: read.document, fetched: "2026-11-01", crawled: "2026-11-01" };

				const judged = await tracking(stored, () => track().judge(read));

				expect(judged.page).toBeUndefined();
				expect(judged.deltas.map(state)).toMatchObject([{
					digest: read.document, fetched: "2026-11-01", crawled: "2026-11-01", content: pack(read.snapshot.body)
				}]);

			});

			it("clears the count of changes and the outcome of a failed request", async () => {

				const read = await page("same");
				const stored = { digest: read.document, changes: 3, size: 1, asked: "2026-11-23", outcome: "unavailable 503" };

				const [cleared] = (await tracking(recorded("same", stored), () => track().judge(read))).deltas.map(state);

				expect(cleared).toMatchObject({ changes: 0 });
				expect(cleared).not.toHaveProperty("asked");
				expect(cleared).not.toHaveProperty("outcome");

			});

		});

		describe("pages reading differently", () => {

			it("hands the page over for extraction, stating nothing yet", async () => {

				const read = await page("second");
				const stored = { digest: "first", fetched: "2026-11-23", crawled: "2026-11-23", changes: 0, size: 1 };

				expect(await tracking(recorded("first", stored), () => track().judge(read))).toEqual({ deltas: [], page: read });

			});

			it("leaves a page changing for the third time in a row alone until its wait is over", async () => {

				const read = await page("fourth");
				const stored = { digest: "third", fetched: today, crawled: today, changes: 2, size: 1 };

				expect(await tracking(recorded("third", stored), () => track().judge(read))).toEqual({ deltas: [] });

			});

			it("takes a new key for an unchanged page read differently, resetting its count and extracting nothing", async () => {

				const read = await page("same");
				const stored = { digest: "v1 same", fetched: "2026-11-01", crawled: "2026-11-01", changes: 1, size: 1 };

				const judged = await tracking(recorded("same", stored), () => track({
					key: ({ document }) => `v2 ${document}`
				}).judge(read));

				expect(judged.page).toBeUndefined();
				expect(judged.deltas.map(state)).toMatchObject([{
					digest: `v2 ${read.document}`, fetched: "2026-11-01", crawled: "2026-11-01", changes: 0
				}]);

			});

			it("extracts a changed page whose key rule changed as well", async () => {

				const read = await page("second");
				const stored = { digest: "v1 first", fetched: "2026-11-01", crawled: "2026-11-01", size: 1 };

				const judged = await tracking(recorded("first", stored), () => track({
					key: ({ document }) => `v2 ${document}`
				}).judge(read));

				expect(judged.page).toBe(read);

			});

			it("extracts a changed page with no kept copy to re-key it from", async () => {

				const read = await page("second");
				const stored = { digest: "first", fetched: "2026-11-01", crawled: "2026-11-01" };

				expect((await tracking(stored, () => track().judge(read))).page).toBe(read);

			});

			it("reports the second change in a row with the difference between the two readings", async () => {

				const read = await page("second");
				const stored = { digest: "first", fetched: "2026-11-23", crawled: "2026-11-23", changes: 1, size: 1 };

				const [, messages] = await logged(() => tracking(recorded("first", stored), () => track().judge(read)));

				expect(messages).toEqual([expect.stringContaining("changed twice in a row:\n- first\n+ second")]);

			});

			it("reports neither the first change nor a re-keyed reading", async () => {

				const [, messages] = await logged(async () => {

					const read = await page("same");

					await tracking(recorded("first", { digest: "first", changes: 0, size: 1 }), () => track().judge(read));
					await tracking(recorded("same", { digest: "v1 same", changes: 1, size: 1 }), () => track({
						key: ({ document }) => `v2 ${document}`
					}).judge(read));

				});

				expect(messages).toEqual([]);

			});

		});

		describe("pages listed more than once", () => {

			it("hands a page over for extraction once a run, however often the scan lists it", async () => {

				const read = await page("first");

				const [first, second] = await tracking(undefined, async () => {

					const pages = track();

					return [await pages.judge(read), await pages.judge(read)];

				});

				expect(first).toEqual({ deltas: [], page: read });
				expect(second).toEqual({ deltas: [] });

			});

			it("judges a page listed again while its first reading is still being settled once", async () => {

				const read = await page("first");

				const judged = await tracking(undefined, async () => {

					const pages = track();

					return Promise.all([pages.judge(read), pages.judge(read)]);

				});

				expect(judged.filter(({ page }) => page !== undefined)).toHaveLength(1);

			});

		});

		describe("pages whose extraction failed", () => {

			it("extracts the page again once the wait is over, keeping the count of changes", async () => {

				const read = await page("same");
				const stored = { digest: read.document, fetched: "2026-11-23", crawled: "2026-11-22", changes: 2, size: 1 };

				const attempt = await tracking(recorded("same", stored), async () => {

					const pages = track();
					const judged = await pages.judge(read);

					expect(judged).toEqual({ deltas: [], page: read });

					return pages.attempted(read, true);

				});

				expect(state(attempt)).toMatchObject({ changes: 2, fetched: today, crawled: today });

			});

		});

		describe("failed requests", () => {

			it("records the failure, extracting nothing", async () => {

				const judged = await tracking(recorded("same", { digest: "same", changes: 1, size: 1 }), () => track().judge({
					url, failure: { outcome: "unavailable", status: 503, reason: "Service Unavailable" }
				}));

				expect(judged.page).toBeUndefined();
				expect(judged.deltas.map(state)).toEqual([{ id: url, source, asked: today, outcome: "unavailable 503" }]);

			});

		});

		describe("record identifiers", () => {

			it("judges a page against the record filed under the identifier given", async () => {

				const read = await page("same");
				const id = "https://data.ec2u.eu/pages/units/test/lead";

				const judged = await storing({ [id]: recorded("same", { digest: read.document, size: 1 }) }, () => track().judge(read, id));

				expect(judged).toEqual({ deltas: [] });

			});

		});

		describe("forced runs", () => {

			it("extracts every page afresh, whatever its record states", async () => {

				const read = await page("same");
				const stored = { digest: read.document, fetched: today, crawled: today, changes: 4, size: 1 };

				const judged = await tracking(recorded("same", stored), () => track({
					force: true, known: new Set([read.document])
				}).judge(read));

				expect(judged.page).toBe(read);

			});

		});

		describe("witness", () => {

			/**
			 * Judges `page` against `record`, filed under `id`, returning what the witness was told, each reading paired
			 * with the kept page it resolves to while the execution lasts.
			 */
			async function witnessed(record: undefined | object, page: Read | Failed, {

				key,
				id = url

			}: {

				readonly key?: (page: Read) => string
				readonly id?: string

			} = {}): Promise<readonly (readonly [Reading, unknown])[]> {

				const readings: Reading[] = []; // filled by the witness as pages are judged

				return storing(record === undefined ? {} : { [id]: record }, async () => {

					await track(key === undefined ? {} : { key }).judge(page, id);

					return Promise.all(readings.map(async reading => [reading, await reading.kept?.()] as const));

				}, reading => { readings.push(reading); });

			}

			it.each([
				["reading as recorded", "same", { size: 1 }],
				["reading differently", "before", { changes: 0, size: 1 }],
				["left waiting", "before", { fetched: today, crawled: today, changes: 2, size: 1 }]
			])("tells about a page %s", async (_, text, stored) => {

				const read = await page("same");
				const record = recorded(text, { ...stored, digest: (await page(text)).document });

				expect((await witnessed(record, read)).map(([reading]) => reading)).toEqual([
					expect.objectContaining({ name: url, key: read.document, document: read.document })
				]);

			});

			it("tells what was read under the identifier given, with the kept page keyed by the current code", async () => {

				const id = "https://data.ec2u.eu/pages/units/test/lead";

				const read = await page("second");
				const before = await page("first");

				expect(await witnessed(recorded("first", { digest: "v1", size: 1 }), read, {
					id, key: ({ document }) => `v2 ${document}`
				})).toEqual([[
					{
						pipeline, id, name: url, key: `v2 ${read.document}`, recorded: "v1", document: read.document,
						kept: expect.any(Function)
					},
					{ key: `v2 ${before.document}`, document: before.document }
				]]);

			});

			it("tells no recorded key and resolves no kept page for a page never recorded", async () => {

				const read = await page("same");

				expect(await witnessed(undefined, read)).toStrictEqual([[
					{
						pipeline, id: url, name: url, key: read.document, document: read.document,
						kept: expect.any(Function)
					},
					undefined
				]]);

			});

			it("resolves no kept page for a record keeping none", async () => {
				expect((await witnessed({ digest: "first" }, await page("second"))).map(([, kept]) => kept)).toEqual([
					undefined
				]);
			});

			it("tells nothing about a failed request", async () => {
				expect(await witnessed(undefined, {
					url, failure: { outcome: "unavailable", status: 503, reason: "Service Unavailable" }
				})).toEqual([]);
			});

		});

	});

	describe("failed()", () => {

		it("states the failure alone, leaving the key and the kept page as they were", async () => {

			const failed = await tracking(undefined, async () => track().failed({
				url, failure: { outcome: "missing", status: 404, reason: "Not Found" }
			}));

			expect(failed.slice(0, 2)).toEqual([url, Request]);
			expect(state(failed)).toEqual({ id: url, source, asked: today, outcome: "missing 404" });

		});

		it("states an unanswered request without a status", async () => {

			const failed = await tracking(undefined, async () => track().failed({
				url, failure: { outcome: "unavailable", reason: "ETIMEDOUT" }
			}));

			expect(state(failed)).toMatchObject({ outcome: "unavailable" });

		});

		it("files the failure under the identifier given", async () => {

			const id = "https://data.ec2u.eu/pages/units/test/lead";

			const failed = await tracking(undefined, async () => track().failed({
				url, failure: { outcome: "unavailable", reason: "ETIMEDOUT" }
			}, id));

			expect(failed[0]).toBe(id);
			expect(state(failed)).toMatchObject({ id });

		});

	});

	describe("attempted()", () => {

		it("records the attempt with the page as received", async () => {

			const read = await page("first");

			const attempt = await tracking(undefined, async () => {

				const pages = track();

				await pages.judge(read);

				return pages.attempted(read, true);

			});

			expect(attempt.slice(0, 2)).toEqual([url, Page]);
			expect(state(attempt)).toEqual({
				id: url,
				source,
				digest: read.document,
				fetched: today,
				crawled: today,
				changes: 0,
				content: pack(read.snapshot.body),
				size: pack(read.snapshot.body).length,
				location: url,
				media: "text/html; charset=utf-8"
			});

		});

		it("records an attempt that yielded nothing, without a day of success", async () => {

			const read = await page("first");

			const attempt = await tracking(undefined, async () => {

				const pages = track();

				await pages.judge(read);

				return pages.attempted(read, false);

			});

			expect(state(attempt)).toMatchObject({ digest: read.document, fetched: today, changes: 0, failures: 1 });
			expect(state(attempt)).not.toHaveProperty("crawled");

		});

		it("counts one more failure in a row when the extraction yields nothing again", async () => {

			const read = await page("same");
			const stored = { digest: read.document, fetched: "2026-11-20", crawled: "2026-11-01", failures: 2, size: 1 };

			const attempt = await tracking(recorded("same", stored), async () => {

				const pages = track();

				await pages.judge(read);

				return pages.attempted(read, false);

			});

			expect(state(attempt)).toMatchObject({ fetched: today, crawled: "2026-11-01", failures: 3 });

		});

		it("clears the count of failures when the extraction succeeds", async () => {

			const read = await page("same");
			const stored = { digest: read.document, fetched: "2026-11-20", crawled: "2026-11-01", failures: 2, size: 1 };

			const attempt = await tracking(recorded("same", stored), async () => {

				const pages = track();

				await pages.judge(read);

				return pages.attempted(read, true);

			});

			expect(state(attempt)).toMatchObject({ fetched: today, crawled: today });
			expect(state(attempt)).not.toHaveProperty("failures");

		});

		it("counts the change the reading found", async () => {

			const read = await page("second");
			const stored = { digest: "first", fetched: "2026-11-23", crawled: "2026-11-23", changes: 0, size: 1 };

			const attempt = await tracking(recorded("first", stored), async () => {

				const pages = track();

				await pages.judge(read);

				return pages.attempted(read, true);

			});

			expect(state(attempt)).toMatchObject({ digest: read.document, changes: 1, fetched: today, crawled: today });

		});

		it("keeps the day of the last success when the extraction yields nothing", async () => {

			const read = await page("second");
			const stored = { digest: "first", fetched: "2026-11-23", crawled: "2026-11-23", changes: 1, size: 1 };

			const attempt = await tracking(recorded("first", stored), async () => {

				const pages = track();

				await pages.judge(read);

				return pages.attempted(read, false);

			});

			expect(state(attempt)).toMatchObject({ changes: 2, fetched: today, crawled: "2026-11-23" });

		});

		it("files the attempt under the identifier given", async () => {

			const read = await page("first");
			const id = "https://data.ec2u.eu/pages/units/test/lead";

			const attempt = await tracking(undefined, async () => {

				const pages = track();

				await pages.judge(read, id);

				return pages.attempted(read, true, id);

			});

			expect(attempt[0]).toBe(id);
			expect(state(attempt)).toMatchObject({ id, location: url });

		});

	});

	describe("close()", () => {

		it("logs what became of the pages read", async () => {

			const [, messages] = await logged(() => tracking(undefined, async () => {

				const pages = track();
				const read = await page("first");

				await pages.judge(read);
				await pages.judge(read);
				await pages.judge({ url: `${url}/other`, failure: { outcome: "unavailable", reason: "ETIMEDOUT" } });

				pages.attempted(read, true);
				pages.close();

			}));

			expect(messages.at(-1)).toBe(`pages of <${pipeline}>: `
				+"1 read, 1 repeated, 0 unchanged, 0 carried, 0 rekeyed, 0 waiting, 0 changed, 1 failed, 1 extracted, 0 dropped"
			);

		});

	});

	describe("successive runs", () => {

		/**
		 * Reads the page served on each day as `text`, starting from `record`, and lists the days it was extracted.
		 */
		async function runs(record: undefined | object, ...days: readonly (readonly [day: string, text: string])[]) {

			const { extracted } = await days.reduce<Promise<{
				readonly record: undefined | object
				readonly extracted: readonly string[]
			}>>(async (previous, [day, text]) => {

				const { record, extracted } = await previous;
				const read = await page(text);

				const { judged, attempt } = await tracking(record, async () => {

					const pages = track({ day });
					const judged = await pages.judge(read);

					return { judged, attempt: judged.page && pages.attempted(judged.page, text !== "dropped") };

				});

				const written = attempt ?? judged.deltas.at(-1);

				return {
					record: written === undefined ? record : state(written),
					extracted: attempt === undefined ? extracted : [...extracted, day]
				};

			}, Promise.resolve({ record, extracted: [] }));

			return extracted;

		}

		/**
		 * The record of the page as served on the first day with `v0`, extracted then.
		 */
		async function original() {
			return recorded("v0", { digest: (await page("v0")).document, fetched: "2026-11-01", crawled: "2026-11-01", size: 1 });
		}

		it("leaves a page whose entry was dropped alone the same day and extracts it again from the next", async () => {

			expect(await runs(undefined,
				["2026-11-02", "dropped"],
				["2026-11-02", "dropped"],
				["2026-11-03", "v1"]
			)).toEqual(["2026-11-02", "2026-11-03"]);

		});

		it("extracts a page whose entry is dropped night after night at growing intervals", async () => {

			expect(await runs(undefined,
				...Array.from({ length: 29 }, (_, index): readonly [string, string] => [
					`2026-11-${String(index+2).padStart(2, "0")}`, "dropped"
				])
			)).toEqual(["2026-11-02", "2026-11-03", "2026-11-05", "2026-11-09", "2026-11-17"]);

		});

		it("extracts a page edited once, once, without reporting it", async () => {

			const [extracted, messages] = await logged(async () => runs(await original(),
				["2026-11-02", "v1"],
				["2026-11-03", "v1"],
				["2026-11-04", "v1"]
			));

			expect(extracted).toEqual(["2026-11-02"]);
			expect(messages.filter(message => message.includes("changed"))).toEqual([]);

		});

		it("extracts a page edited on two consecutive days both times", async () => {

			expect(await runs(await original(),
				["2026-11-02", "v1"],
				["2026-11-03", "v2"]
			)).toEqual(["2026-11-02", "2026-11-03"]);

		});

		it("extracts a page changing on every read at growing intervals, reporting its second change", async () => {

			const [extracted, messages] = await logged(async () => runs(await original(),
				...Array.from({ length: 9 }, (_, index): readonly [string, string] => [
					`2026-11-${String(index+2).padStart(2, "0")}`, `v${index+1}`
				])
			));

			expect(extracted).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-06", "2026-11-10"]);
			expect(messages.filter(message => message.includes("changed twice"))).toEqual([
				expect.stringContaining("- v1\n+ v2")
			]);

		});

	});

});

describe("delist()", () => {

	async function delisting(stored: readonly string[], scanned: readonly string[], along?: (id: string) => readonly Delta[]) {
		return storing(Object.fromEntries(stored.map(id => [id, { source }])), () => pipe(
			(items(scanned))
			(delist(source, along))
			(toArray())
		));
	}

	it("retracts the records of the pages the scan no longer names", async () => {

		expect(await delisting(["a", "b", "c"], ["a", "b"])).toEqual([["c", Page, null]]);

	});

	it("follows each retraction with what the page takes with it", async () => {

		expect(await delisting(["a", "b", "c"], ["a", "b"], id => [[`${id}/event`, Page, null]]))
			.toEqual([["c", Page, null], ["c/event", Page, null]]);

	});

	it("retracts nothing on a scan leaving in place less than half of the records", async () => {

		expect(await delisting(["a", "b", "c", "d", "e"], ["a", "b"])).toEqual([]);

	});

	it("keeps the record of a scanned address carrying a query", async () => {

		expect(await delisting(["a%3Fid=1", "b", "c"], ["a?id=1", "b"])).toEqual([["c", Page, null]]);

	});

});

describe("recall()", () => {

	it("recalls the records of the source by identifier", async () => {

		const records = await storing({ [url]: { digest: "a", fetched: "2026-11-01", changes: 2 } }, () =>
			recall({ source, force: false, known: new Set() }).records
		);

		expect(records).toEqual(new Map([
			[url, { id: url, digest: "a", fetched: "2026-11-01", changes: 2 }]
		]));

	});

	it("recalls the keys carried over, once known", async () => {

		const known = Promise.resolve(new Set(["a"]));

		expect(await storing({}, () => recall({ source, force: false, known }).legacy)).toEqual(new Set(["a"]));

	});

	it("counts the readings held as records or as carried keys, whichever is more", async () => {

		const stored = { [url]: { digest: "a" }, [`${url}/2`]: { digest: "b" } };

		expect(await storing(stored, () => recall({ source, force: false, known: new Set(["a", "b", "c"]) }).held)).toBe(3);
		expect(await storing(stored, () => recall({ source, force: false, known: new Set(["a"]) }).held)).toBe(2);

	});

	it("recalls nothing under force", async () => {

		const recalled = await storing({ [url]: { digest: "a" } }, async () => {

			const { records, legacy, held } = recall({ source, force: true, known: new Set(["a"]) });

			return [await records, await legacy, await held];

		});

		expect(recalled).toEqual([new Map(), new Set(), 0]);

	});

});

describe("assess()", () => {

	describe("unknown pages", () => {

		it("extracts a page never recorded", async () => {
			expect(assess(undefined, "a", today)).toBe("new");
		});

		it("extracts a page whose record states failed requests only", async () => {
			expect(assess({ outcome: "unavailable" }, "a", today)).toBe("new");
		});

	});

	describe("current pages", () => {

		it("skips a page reading as it did", async () => {
			expect(assess({ digest: "a", fetched: "2026-11-01", crawled: "2026-11-01" }, "a", today)).toBe("current");
		});

		it("treats a page recorded without dates as current", async () => {
			expect(assess({ digest: "a" }, "a", today)).toBe("current");
			expect(assess({ digest: "a" }, "b", today)).toBe("changed");
		});

	});

	describe("changing pages", () => {

		it("extracts the first change at once", async () => {
			expect(assess({ digest: "a", fetched: today, crawled: today }, "b", today)).toBe("changed");
		});

		it("extracts the second change in a row at once", async () => {
			expect(assess({ digest: "a", fetched: today, crawled: today, changes: 1 }, "b", today)).toBe("changed");
		});

		it("makes the third change in a row wait a day", async () => {
			expect(assess({ digest: "a", fetched: today, crawled: today, changes: 2 }, "b", today)).toBe("waiting");
			expect(assess({ digest: "a", fetched: "2026-11-23", crawled: "2026-11-23", changes: 2 }, "b", today))
				.toBe("changed");
		});

		it("makes later changes wait twice as long each time", async () => {
			expect(assess({ digest: "a", fetched: "2026-11-23", crawled: "2026-11-23", changes: 3 }, "b", today))
				.toBe("waiting");
			expect(assess({ digest: "a", fetched: "2026-11-22", crawled: "2026-11-22", changes: 3 }, "b", today))
				.toBe("changed");
			expect(assess({ digest: "a", fetched: "2026-11-21", crawled: "2026-11-21", changes: 4 }, "b", today))
				.toBe("waiting");
			expect(assess({ digest: "a", fetched: "2026-11-20", crawled: "2026-11-20", changes: 4 }, "b", today))
				.toBe("changed");
		});

		it("skips a page that reads the same again, however often it changed", async () => {
			expect(assess({ digest: "a", fetched: today, crawled: today, changes: 9 }, "a", today)).toBe("current");
		});

	});

	describe("failing pages", () => {

		it("waits until the next day after a first failure", async () => {
			expect(assess({ digest: "a", fetched: today, crawled: "2026-11-22", failures: 1 }, "a", today))
				.toBe("waiting");
			expect(assess({ digest: "a", fetched: "2026-11-23", crawled: "2026-11-22", failures: 1 }, "a", today))
				.toBe("retry");
		});

		it("waits a day after a failure recorded without a count", async () => {
			expect(assess({ digest: "a", fetched: today, crawled: "2026-11-22" }, "a", today)).toBe("waiting");
			expect(assess({ digest: "a", fetched: "2026-11-23", crawled: "2026-11-22" }, "a", today)).toBe("retry");
		});

		it("waits twice as long after each further failure in a row", async () => {
			expect(assess({ digest: "a", fetched: "2026-11-23", crawled: "2026-11-01", failures: 2 }, "a", today))
				.toBe("waiting");
			expect(assess({ digest: "a", fetched: "2026-11-22", crawled: "2026-11-01", failures: 2 }, "a", today))
				.toBe("retry");
			expect(assess({ digest: "a", fetched: "2026-11-21", crawled: "2026-11-01", failures: 3 }, "a", today))
				.toBe("waiting");
			expect(assess({ digest: "a", fetched: "2026-11-20", crawled: "2026-11-01", failures: 3 }, "a", today))
				.toBe("retry");
		});

		it("waits at most 30 days", async () => {
			expect(assess({ digest: "a", fetched: "2026-10-26", crawled: "2026-08-01", failures: 9 }, "a", today))
				.toBe("waiting");
			expect(assess({ digest: "a", fetched: "2026-10-25", crawled: "2026-08-01", failures: 9 }, "a", today))
				.toBe("retry");
		});

		it("waits as long for a page that never succeeded", async () => {
			expect(assess({ digest: "a", fetched: today, failures: 1 }, "a", today)).toBe("waiting");
			expect(assess({ digest: "a", fetched: "2026-11-23", failures: 1 }, "a", today)).toBe("retry");
		});

		it("waits whether or not the page changed", async () => {
			expect(assess({ digest: "a", fetched: today, failures: 1 }, "b", today)).toBe("waiting");
			expect(assess({ digest: "a", fetched: "2026-11-23", crawled: "2026-11-01", failures: 2 }, "b", today))
				.toBe("waiting");
		});

		it("counts a change found once the wait is over", async () => {
			expect(assess({ digest: "a", fetched: "2026-11-23", crawled: "2026-11-22" }, "b", today)).toBe("changed");
		});

	});

});

describe("streak()", () => {

	it("counts one more change for a changed page", async () => {
		expect(streak("changed", { digest: "a", changes: 2 })).toBe(3);
		expect(streak("changed", { digest: "a" })).toBe(1);
	});

	it("keeps the count of a page tried again", async () => {
		expect(streak("retry", { digest: "a", changes: 2 })).toBe(2);
		expect(streak("retry", { digest: "a" })).toBe(0);
	});

	it.each<Verdict>(["new", "current", "waiting"])("counts no change for a %s page", async verdict => {
		expect(streak(verdict, { digest: "a", changes: 2 })).toBe(0);
	});

});

describe("delay()", () => {

	it("grows from the third change in a row, up to 30 days", async () => {
		expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(delay)).toEqual([0, 0, 1, 2, 4, 8, 16, 30, 30]);
	});

});

describe("pause()", () => {

	it("doubles from a day with every failure in a row, up to 30 days", async () => {
		expect([1, 2, 3, 4, 5, 6, 7].map(pause)).toEqual([1, 2, 4, 8, 16, 30, 30]);
	});

	it("waits a day for a failure never counted", async () => {
		expect(pause(0)).toBe(1);
	});

});

describe("difference()", () => {

	it("states the lines found in one reading only", async () => {
		expect(difference("# Title\nold line\nshared", "# Title\nshared\nnew line")).toBe("- old line\n+ new line");
	});

	it("states nothing for readings holding the same lines", async () => {
		expect(difference("a\nb", "a\nb")).toBe("");
	});

	it("cuts long sides and long lines short", async () => {

		const lines = Array.from({ length: 25 }, (_, index) => `${index} ${"x".repeat(300)}`).join("\n");
		const stated = difference(lines, "").split("\n");

		expect(stated).toHaveLength(21+1); // 20 lines, the count of those left out, and the one empty line added
		expect(stated[0]).toHaveLength(2+200);
		expect(stated[20]).toBe("- … 5 more");

	});

});
