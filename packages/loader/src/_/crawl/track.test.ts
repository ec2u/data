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
import { main } from "../clean.js";
import { type Failed, type Read, restore } from "./read.js";
import { directory } from "../sync/index.core.js";
import { type Kept, Page, Unserved } from "./index.core.js";
import { pack, type Snapshot } from "./snapshot.js";
import { tracker } from "./track.js";
import { createWitness, type Reading, type Witness } from "../sync/witness.js";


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

		lookup: async ({ entry, shape }: { entry: string, shape: () => unknown }) => (shape(), entry === directory.id
				? { id: directory.id, resources: Object.entries(stored).map(([id, record]) => ({ id, ...record })) }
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
	function recorded(text: string, stored: Kept): object {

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
				const stored = { digest: read.document, tried: "2026-11-01", succeeded: "2026-11-01", changes: 0, size: 1 };

				expect(await tracking(recorded("same", stored), () => track().judge(read))).toEqual({ deltas: [] });

			});

			it("completes a record kept before pages were", async () => {

				const read = await page("same");
				const stored = { digest: read.document, tried: "2026-11-01", succeeded: "2026-11-01" };

				const judged = await tracking(stored, () => track().judge(read));

				expect(judged.page).toBeUndefined();
				expect(judged.deltas.map(state)).toMatchObject([{
					digest: read.document, tried: "2026-11-01", succeeded: "2026-11-01", content: pack(read.snapshot.body)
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
				const stored = { digest: "first", tried: "2026-11-23", succeeded: "2026-11-23", changes: 0, size: 1 };

				expect(await tracking(recorded("first", stored), () => track().judge(read))).toEqual({ deltas: [], page: read });

			});

			it("leaves a page changing for the third time in a row alone until its wait is over", async () => {

				const read = await page("fourth");
				const stored = { digest: "third", tried: today, succeeded: today, changes: 2, size: 1 };

				expect(await tracking(recorded("third", stored), () => track().judge(read))).toEqual({ deltas: [] });

			});

			it("takes a new key for an unchanged page read differently, resetting its count and extracting nothing", async () => {

				const read = await page("same");
				const stored = { digest: "v1 same", tried: "2026-11-01", succeeded: "2026-11-01", changes: 1, size: 1 };

				const judged = await tracking(recorded("same", stored), () => track({
					key: ({ document }) => `v2 ${document}`
				}).judge(read));

				expect(judged.page).toBeUndefined();
				expect(judged.deltas.map(state)).toMatchObject([{
					digest: `v2 ${read.document}`, tried: "2026-11-01", succeeded: "2026-11-01", changes: 0
				}]);

			});

			it("extracts a changed page whose key rule changed as well", async () => {

				const read = await page("second");
				const stored = { digest: "v1 first", tried: "2026-11-01", succeeded: "2026-11-01", size: 1 };

				const judged = await tracking(recorded("first", stored), () => track({
					key: ({ document }) => `v2 ${document}`
				}).judge(read));

				expect(judged.page).toBe(read);

			});

			it("extracts a changed page with no kept copy to re-key it from", async () => {

				const read = await page("second");
				const stored = { digest: "first", tried: "2026-11-01", succeeded: "2026-11-01" };

				expect((await tracking(stored, () => track().judge(read))).page).toBe(read);

			});

			it("reports the second change in a row with the difference between the two readings", async () => {

				const read = await page("second");
				const stored = { digest: "first", tried: "2026-11-23", succeeded: "2026-11-23", changes: 1, size: 1 };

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
				const stored = { digest: read.document, tried: "2026-11-23", succeeded: "2026-11-22", changes: 2, size: 1 };

				const attempt = await tracking(recorded("same", stored), async () => {

					const pages = track();
					const judged = await pages.judge(read);

					expect(judged).toEqual({ deltas: [], page: read });

					return pages.attempted(read, true);

				});

				expect(state(attempt)).toMatchObject({ changes: 2, tried: today, succeeded: today });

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

			it("states the failure alone, leaving the key and the kept page as they were", async () => {

				const { deltas: [failed] } = await tracking(undefined, async () => track().judge({
					url, failure: { outcome: "missing", status: 404, reason: "Not Found" }
				}));

				expect(failed?.slice(0, 2)).toEqual([url, Unserved]);
				expect(failed === undefined ? {} : state(failed))
					.toEqual({ id: url, source, asked: today, outcome: "missing 404" });

			});

			it("states an unanswered request without a status", async () => {

				const { deltas } = await tracking(undefined, async () => track().judge({
					url, failure: { outcome: "unavailable", reason: "ETIMEDOUT" }
				}));

				expect(deltas.map(state)).toMatchObject([{ outcome: "unavailable" }]);

			});

			it("files the failure under the identifier given", async () => {

				const id = "https://data.ec2u.eu/pages/units/test/lead";

				const { deltas } = await tracking(undefined, async () => track().judge({
					url, failure: { outcome: "unavailable", reason: "ETIMEDOUT" }
				}, id));

				expect(deltas.map(([entry]) => entry)).toEqual([id]);
				expect(deltas.map(state)).toMatchObject([{ id }]);

			});

			it("files the pages of a pipe naming no source under the pipe itself", async () => {

				const { deltas } = await tracking(undefined, async () =>
					tracker<Read>({ pipeline, clean: main(), key: ({ document }) => document, today }).judge({
						url, failure: { outcome: "unavailable", reason: "ETIMEDOUT" }
					})
				);

				expect(deltas.map(state)).toMatchObject([{ source }]);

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
				const stored = { digest: read.document, tried: today, succeeded: today, changes: 4, size: 1 };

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
				["left waiting", "before", { tried: today, succeeded: today, changes: 2, size: 1 }]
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
				tried: today,
				succeeded: today,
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

			expect(state(attempt)).toMatchObject({ digest: read.document, tried: today, changes: 0, failures: 1 });
			expect(state(attempt)).not.toHaveProperty("succeeded");

		});

		it("counts one more failure in a row when the extraction yields nothing again", async () => {

			const read = await page("same");
			const stored = { digest: read.document, tried: "2026-11-20", succeeded: "2026-11-01", failures: 2, size: 1 };

			const attempt = await tracking(recorded("same", stored), async () => {

				const pages = track();

				await pages.judge(read);

				return pages.attempted(read, false);

			});

			expect(state(attempt)).toMatchObject({ tried: today, succeeded: "2026-11-01", failures: 3 });

		});

		it("clears the count of failures when the extraction succeeds", async () => {

			const read = await page("same");
			const stored = { digest: read.document, tried: "2026-11-20", succeeded: "2026-11-01", failures: 2, size: 1 };

			const attempt = await tracking(recorded("same", stored), async () => {

				const pages = track();

				await pages.judge(read);

				return pages.attempted(read, true);

			});

			expect(state(attempt)).toMatchObject({ tried: today, succeeded: today });
			expect(state(attempt)).not.toHaveProperty("failures");

		});

		it("counts the change the reading found", async () => {

			const read = await page("second");
			const stored = { digest: "first", tried: "2026-11-23", succeeded: "2026-11-23", changes: 0, size: 1 };

			const attempt = await tracking(recorded("first", stored), async () => {

				const pages = track();

				await pages.judge(read);

				return pages.attempted(read, true);

			});

			expect(state(attempt)).toMatchObject({ digest: read.document, changes: 1, tried: today, succeeded: today });

		});

		it("keeps the day of the last success when the extraction yields nothing", async () => {

			const read = await page("second");
			const stored = { digest: "first", tried: "2026-11-23", succeeded: "2026-11-23", changes: 1, size: 1 };

			const attempt = await tracking(recorded("first", stored), async () => {

				const pages = track();

				await pages.judge(read);

				return pages.attempted(read, false);

			});

			expect(state(attempt)).toMatchObject({ changes: 2, tried: today, succeeded: "2026-11-23" });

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

	describe("allowance", () => {

		/**
		 * Runs `task` against a stand-in for the store holding `held` records for {@link source}, and keeping the
		 * account of what the source had extracted today.
		 */
		async function accounting<V>(held: number, task: () => Promise<V>): Promise<V> {

			const account: object[] = []; // filled as the day's account is replaced, the last entry standing

			// ;(cast) a stand-in for the store, answering the listing of records and keeping the one account

			const store = {

				lookup: async ({ entry, shape }: { entry: string, shape: () => unknown }) => (shape(), entry === directory.id
						? { id: directory.id, resources: Array.from({ length: held }, (_, index) => ({ id: `${url}/${index}` })) }
						: { id: entry, ...account.at(-1) }
				),

				insert: async ({ state }: { state: object }) => { account.push(state); }

			} as unknown as Store;

			return executor(bind(createStore, () => store))(task);

		}

		async function admitting(held: number, count: number) {
			return accounting(held, async () => {

				const pages = track();
				const reads = await Promise.all(Array.from({ length: count }, async (_, index) => ({
					...await page(`text ${index}`), url: `${url}/${index}`
				})));

				const admitted = await pipe(
					(items(reads))
					(pages.admit())
					(toArray())
				);

				return { admitted: admitted.map(({ url }) => url), close: () => pages.close() };

			});
		}

		it("admits every page of a source the store does not hold yet", async () => {

			const { admitted, close } = await admitting(0, 12);

			expect(admitted).toHaveLength(12);
			expect(close).not.toThrow();

		});

		it("admits the first pages of a source already held, up to the allowance of the day", async () => {

			const { admitted } = await admitting(1, 12);

			expect(admitted).toEqual(Array.from({ length: 10 }, (_, index) => `${url}/${index}`));

		});

		it("fails the run on closing once a page was refused", async () => {

			const { close } = await admitting(1, 12);

			expect(close).toThrow(RangeError);

		});

	});

	describe("delist()", () => {

		async function delisting(stored: readonly string[], scanned: readonly string[], along?: (url: string) => readonly Delta[]) {
			return storing(Object.fromEntries(stored.map(id => [id, { source }])), () => pipe(
				(items(scanned))
				(track().delist(along))
				(toArray())
			));
		}

		it("retracts the records of the pages the scan no longer lists", async () => {

			expect(await delisting([`${url}/a`, `${url}/b`, `${url}/c`], [`${url}/a`, `${url}/b`]))
				.toEqual([[`${url}/c`, Page, null]]);

		});

		it("keeps the record of a scanned address carrying a query", async () => {

			expect(await delisting([`${url}%3Fid=1`, `${url}/b`, `${url}/c`], [`${url}?id=1`, `${url}/b`]))
				.toEqual([[`${url}/c`, Page, null]]);

		});

		it("follows each retraction with what the page at its address takes with it", async () => {

			expect(await delisting([`${url}%3Fid=1`, `${url}/b`, `${url}/c`], [`${url}/b`, `${url}/c`], address => [
				[`${address}#event`, Page, null]
			])).toEqual([
				[`${url}%3Fid=1`, Page, null],
				[`${url}?id=1#event`, Page, null]
			]);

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
			return recorded("v0", { digest: (await page("v0")).document, tried: "2026-11-01", succeeded: "2026-11-01", size: 1 });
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
