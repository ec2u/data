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

import { createStore, delta, type Delta } from "@grafctory/data-store";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { filter, flat, map } from "@grafctory/flow/tasks";
import { bind, executor } from "@grafctory/gear";
import type { Store } from "@grafctory/keep";
import { configureSync, resetSync } from "@grafctory/tape";
import { describe, expect, it } from "vitest";
import type { Allowance, Extraction } from "./allowance.js";
import { attend, type Entry, register, roster } from "./entries.js";
import { directory, Memory } from "./index.core.js";
import { createWitness, type Reading, type Witness } from "./witness.js";


const today = "2026-11-24";

const pipeline = "/units/test";
const source = "https://data.ec2u.eu/pages/units/test";
const entry = "unit-1";


/**
 * Runs `task` against a stand-in for the store listing the records `stored` for {@link source}, with `witness` told
 * about what is read.
 */
async function storing<V>(
	stored: Readonly<Record<string, object>>,
	task: () => Promise<V>,
	witness: Witness = createWitness()
): Promise<V> {

	// ;(cast) a stand-in for the store, answering only the listing of records the roster takes

	const store = {

		lookup: async ({ shape }: { shape: () => unknown }) => (shape(), {
			id: directory.id,
			resources: Object.entries(stored).map(([id, record]) => ({ id, ...record }))
		})

	} as unknown as Store;

	return executor(bind(createStore, () => store), bind(createWitness, () => witness))(task);

}

/**
 * Runs `task`, returning what it resolved to and the messages logged about {@link pipeline} meanwhile.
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

function state([, , state]: Delta): object {
	return state ?? {};
}

/**
 * Names the record of the entry listed as `name`, as every register of {@link pipeline} names it.
 */
function filing(name = entry): string {
	return register({ pipeline, force: true, today }).filing(name);
}


describe("register()", () => {

	describe("filing()", () => {

		it("files the records of a pipe under its own source, one per entry", async () => {

			const entries = register({ pipeline, force: true, today });

			expect(entries.source).toBe(source);
			expect(entries.filing(entry)).toMatch(new RegExp(`^${source}/\\w+$`));
			expect(entries.filing(entry)).not.toBe(entries.filing("unit-2"));

		});

	});

	describe("held", () => {

		it("counts the entries held as records or as carried keys, whichever is more", async () => {

			const stored = { [filing()]: { digest: "key" } };

			expect(await storing(stored, () => register({ pipeline, today, known: new Set(["a", "b"]) }).held)).toBe(2);
			expect(await storing(stored, () => register({ pipeline, today }).held)).toBe(1);

		});

		it("counts nothing under force", async () => {

			const stored = { [filing()]: { digest: "key" } };

			expect(await storing(stored, () => register({ pipeline, today, force: true, known: new Set(["key"]) }).held))
				.toBe(0);

		});

	});

	describe("judge()", () => {

		async function judging(stored: Readonly<Record<string, object>>, key: string, known?: ReadonlySet<string>) {
			return storing(stored, () => register({ pipeline, today, ...(known === undefined ? {} : { known }) }).judge(entry, key));
		}

		describe("entries never recorded", () => {

			it("completes the entry, stating nothing yet", async () => {
				expect(await judging({}, "key")).toEqual({ deltas: [], due: true });
			});

			it("carries over the key of an entry completed before records were kept, completing nothing", async () => {

				const judged = await judging({}, "key", new Set(["key"]));

				expect(judged.due).toBe(false);
				expect(judged.deltas.map(state)).toEqual([{ id: filing(), source, digest: "key", changes: 0 }]);

			});

			it("completes an entry whose key is not among the carried ones", async () => {
				expect(await judging({}, "key", new Set(["other"]))).toEqual({ deltas: [], due: true });
			});

		});

		describe("entries listed more than once", () => {

			it("completes an entry once a run, however often the source lists it", async () => {

				const [first, second] = await storing({}, async () => {

					const entries = register({ pipeline, today });

					return Promise.all([entries.judge(entry, "key"), entries.judge(entry, "other")]);

				});

				expect(first).toEqual({ deltas: [], due: true });
				expect(second).toEqual({ deltas: [], due: false });

			});

		});

		describe("entries listed again with other content", () => {

			async function listing(second: string): Promise<readonly string[]> {

				const [, messages] = await logged(() => storing({}, async () => {

					const entries = register({ pipeline, today });

					await entries.judge(entry, "key");
					await entries.judge(entry, second);

				}));

				return messages;

			}

			it("names the entry left out in the log", async () => {
				expect(await listing("other")).toEqual([
					`entry <${entry}> of <${pipeline}> listed again with other content: left out`
				]);
			});

			it("logs nothing about an entry listed again as it was", async () => {
				expect(await listing("key")).toEqual([]);
			});

		});

		describe("entries reading as recorded", () => {

			it("leaves the entry and its record alone", async () => {

				const stored = { [filing()]: { digest: "key", tried: "2026-11-01", succeeded: "2026-11-01", changes: 0 } };

				expect(await judging(stored, "key")).toEqual({ deltas: [], due: false });

			});

			it("clears the count of changes the reading disproves, keeping the days of the record", async () => {

				const stored = { [filing()]: { digest: "key", tried: "2026-11-01", succeeded: "2026-11-01", changes: 3 } };

				const judged = await judging(stored, "key");

				expect(judged.due).toBe(false);
				expect(judged.deltas.map(state)).toEqual([{
					id: filing(), source, digest: "key", tried: "2026-11-01", succeeded: "2026-11-01", changes: 0
				}]);

			});

		});

		describe("entries reading differently", () => {

			it("completes the entry again", async () => {

				const stored = { [filing()]: { digest: "old", tried: "2026-11-01", succeeded: "2026-11-01", changes: 0 } };

				expect(await judging(stored, "new")).toEqual({ deltas: [], due: true });

			});

			it("leaves an entry changing for the third time in a row waiting", async () => {

				const stored = { [filing()]: { digest: "old", tried: today, succeeded: today, changes: 2 } };

				expect(await judging(stored, "new")).toEqual({ deltas: [], due: false });

			});

			it("names an entry left waiting in the log", async () => {

				const stored = { [filing()]: { digest: "old", tried: today, succeeded: today, changes: 2 } };

				const [, messages] = await logged(() => judging(stored, "new"));

				expect(messages).toHaveLength(1);
				expect(messages[0]).toContain(`<${entry}>`);
				expect(messages[0]).toContain("left waiting");

			});

			it("names an entry changing for the second time in a row in the log", async () => {

				const stored = { [filing()]: { digest: "old", tried: "2026-11-23", succeeded: "2026-11-23", changes: 1 } };

				const [judged, messages] = await logged(() => judging(stored, "new"));

				expect(judged.due).toBe(true);
				expect(messages).toHaveLength(1);
				expect(messages[0]).toContain(`<${entry}>`);
				expect(messages[0]).toContain("changed twice in a row");

			});

		});

		describe("entries whose completion failed", () => {

			it("leaves an entry dropped today waiting", async () => {

				const stored = { [filing()]: { digest: "key", tried: today, changes: 0, failures: 1 } };

				expect(await judging(stored, "key")).toEqual({ deltas: [], due: false });

			});

			it("leaves an entry dropped twice in a row waiting two days", async () => {

				const stored = { [filing()]: { digest: "key", tried: "2026-11-23", changes: 0, failures: 2 } };

				expect(await judging(stored, "key")).toEqual({ deltas: [], due: false });

			});

			it("completes the entry again once its wait is over", async () => {

				const stored = { [filing()]: { digest: "key", tried: "2026-11-23", succeeded: "2026-11-22", changes: 0 } };

				expect(await judging(stored, "key")).toEqual({ deltas: [], due: true });

			});

		});

		describe("forced runs", () => {

			it("completes every entry afresh, whatever its record states or its key carries", async () => {

				const stored = { [filing()]: { digest: "key", tried: today, succeeded: today, changes: 4 } };

				const judged = await storing(stored, () => register({
					pipeline, today, force: true, known: new Set(["key"])
				}).judge(entry, "key"));

				expect(judged).toEqual({ deltas: [], due: true });

			});

		});

		describe("witness", () => {

			/**
			 * Judges {@link entry} under `key` against the records `stored`, returning what the witness was told.
			 */
			async function witnessed(stored: Readonly<Record<string, object>>, key: string): Promise<readonly Reading[]> {

				const readings: Reading[] = []; // filled by the witness as entries are judged

				await storing(stored, () => register({ pipeline, today }).judge(entry, key), reading => {
					readings.push(reading);
				});

				return readings;

			}

			it.each([
				["reading as recorded", { digest: "key", changes: 0 }],
				["reading differently", { digest: "old", changes: 0 }],
				["left waiting", { digest: "old", tried: today, succeeded: today, changes: 2 }]
			])("tells the name, the key and the recorded key of an entry %s", async (_, record) => {
				expect(await witnessed({ [filing()]: record }, "key")).toStrictEqual([
					{ pipeline, id: filing(), name: entry, key: "key", recorded: record.digest }
				]);
			});

			it("tells no recorded key for an entry never recorded", async () => {
				expect(await witnessed({}, "key")).toStrictEqual([{ pipeline, id: filing(), name: entry, key: "key" }]);
			});

		});

	});

	describe("attempted()", () => {

		/**
		 * Judges the entry read with `key` against the records `stored`, then records an attempt that `succeeded`.
		 */
		async function attempting(stored: Readonly<Record<string, object>>, key: string, succeeded: boolean) {
			return storing(stored, async () => {

				const entries = register({ pipeline, today });

				await entries.judge(entry, key);

				return entries.attempted(entry, key, succeeded);

			});
		}

		it("records a completed entry as tried and succeeded today", async () => {

			const attempted = await attempting({}, "key", true);

			expect(attempted.slice(0, 2)).toEqual([filing(), Memory]);
			expect(state(attempted)).toEqual({
				id: filing(), source, digest: "key", tried: today, succeeded: today, changes: 0
			});

		});

		it("records a dropped entry never completed as tried and failed today, without a day of success", async () => {

			const attempted = await attempting({}, "key", false);

			expect(state(attempted)).toEqual({
				id: filing(), source, digest: "key", tried: today, changes: 0, failures: 1
			});

		});

		it("records a dropped entry as failed today, keeping the day of its last success and counting the change", async () => {

			const stored = { [filing()]: { digest: "old", tried: "2026-11-01", succeeded: "2026-11-01", changes: 0 } };

			expect(state(await attempting(stored, "new", false))).toEqual({
				id: filing(), source, digest: "new", tried: today, succeeded: "2026-11-01", changes: 1, failures: 1
			});

		});

		it("counts one more failure in a row for an entry dropped again", async () => {

			const stored = {
				[filing()]: { digest: "key", tried: "2026-11-20", succeeded: "2026-11-01", changes: 0, failures: 2 }
			};

			expect(state(await attempting(stored, "key", false))).toMatchObject({
				tried: today, succeeded: "2026-11-01", failures: 3
			});

		});

		it("clears the count of failures of an entry completed", async () => {

			const stored = {
				[filing()]: { digest: "key", tried: "2026-11-20", succeeded: "2026-11-01", changes: 0, failures: 2 }
			};

			const attempted = state(await attempting(stored, "key", true));

			expect(attempted).toMatchObject({ tried: today, succeeded: today });
			expect(attempted).not.toHaveProperty("failures");

		});

		it("keeps the count of changes of an entry tried again", async () => {

			const stored = { [filing()]: { digest: "key", tried: "2026-11-23", succeeded: "2026-11-22", changes: 2 } };

			expect(state(await attempting(stored, "key", true))).toMatchObject({ tried: today, succeeded: today, changes: 2 });

		});

		it("names a dropped entry in the log", async () => {

			const [, messages] = await logged(() => attempting({}, "key", false));

			expect(messages).toEqual([expect.stringContaining(`<${entry}>`)]);

		});

		it("logs nothing about a completed entry", async () => {

			const [, messages] = await logged(() => attempting({}, "key", true));

			expect(messages).toEqual([]);

		});

	});

	describe("close()", () => {

		it("logs what became of the entries read", async () => {

			const stored = {
				[filing("unchanged")]: { digest: "key", tried: "2026-11-01", succeeded: "2026-11-01", changes: 0 },
				[filing("waiting")]: { digest: "key", tried: today, changes: 0, failures: 1 },
				[filing("changed")]: { digest: "old", tried: "2026-11-01", succeeded: "2026-11-01", changes: 0 }
			};

			const [, messages] = await logged(() => storing(stored, async () => {

				const entries = register({ pipeline, today, known: new Set(["carried"]) });

				await entries.judge("new", "key");
				await entries.judge("unchanged", "key");
				await entries.judge("carried", "carried");
				await entries.judge("waiting", "key");
				await entries.judge("changed", "new");
				await entries.judge("changed", "newer");

				entries.attempted("new", "key", true);
				entries.attempted("changed", "new", false);
				entries.close();

			}));

			expect(messages.at(-1)).toBe(`entries of <${pipeline}>: `
				+"5 read, 1 repeated, 1 unchanged, 1 carried, 1 waiting, 1 changed, 1 completed, 1 dropped"
			);

		});

	});

	describe("successive runs", () => {

		/**
		 * Reads the entry with the key given for each day, starting from `record`, and lists the days it was tried; every
		 * attempt succeeds or fails as `succeeds` states.
		 */
		async function runs({ record, known, succeeds }: {

			readonly record?: object
			readonly known?: ReadonlySet<string>
			readonly succeeds: boolean

		}, ...days: readonly (readonly [day: string, key: string])[]): Promise<readonly string[]> {

			const { tried } = await days.reduce<Promise<{
				readonly record: undefined | object
				readonly tried: readonly string[]
			}>>(async (previous, [day, key]) => {

				const { record, tried } = await previous;

				const written = await storing(record === undefined ? {} : { [filing()]: record }, async () => {

					const entries = register({ pipeline, today: day, ...(known === undefined ? {} : { known }) });
					const { deltas, due } = await entries.judge(entry, key);

					return due ? { attempt: entries.attempted(entry, key, succeeds) } : { attempt: undefined, deltas };

				});

				const delta = written.attempt ?? written.deltas?.at(-1);

				return {
					record: delta === undefined ? record : state(delta),
					tried: written.attempt === undefined ? tried : [...tried, day]
				};

			}, Promise.resolve({ record, tried: [] }));

			return tried;

		}

		function nights(from: number, to: number, key: string): readonly (readonly [string, string])[] {
			return Array.from({ length: to-from+1 }, (_, index) => [`2026-11-${String(from+index).padStart(2, "0")}`, key]);
		}

		it("leaves an entry dropped on its first completion alone the same day, trying it again the next", async () => {

			expect(await runs({ succeeds: false },
				["2026-11-02", "key"],
				["2026-11-02", "key"],
				["2026-11-03", "key"]
			)).toEqual(["2026-11-02", "2026-11-03"]);

		});

		it("tries an entry dropped night after night from its first completion at growing intervals", async () => {

			expect(await runs({ succeeds: false },
				...nights(2, 30, "key"),
				["2026-12-02", "key"],
				["2026-12-03", "key"],
				["2027-01-01", "key"],
				["2027-01-02", "key"]
			)).toEqual([
				"2026-11-02", "2026-11-03", "2026-11-05", "2026-11-09", "2026-11-17", "2026-12-03", "2027-01-02"
			]);

		});

		it("tries an entry once completed and then dropped night after night at growing intervals", async () => {

			const completed = { digest: "v0", tried: "2026-11-01", succeeded: "2026-11-01", changes: 0 };

			expect(await runs({ record: completed, succeeds: false }, ...nights(2, 30, "v1")))
				.toEqual(["2026-11-02", "2026-11-03", "2026-11-05", "2026-11-09", "2026-11-17"]);

		});

		it("completes nothing again for an entry carried over by the first run, until it changes", async () => {

			expect(await runs({ known: new Set(["key"]), succeeds: true },
				["2026-11-02", "key"],
				["2026-11-03", "key"],
				["2026-11-04", "edited"]
			)).toEqual(["2026-11-04"]);

		});

	});

});

describe("attend()", () => {

	function resource(draft: string): string {
		return `https://data.ec2u.eu/units/${draft}`;
	}

	function stating(draft: string): Delta {
		return delta(resource(draft), Memory, { id: resource(draft), source });
	}

	/**
	 * Attends to `drafts`, each read with key `key`, against the records `stored`.
	 *
	 * @returns The deltas attended, the drafts completed and what the allowance was told about the drafts offered
	 */
	async function attending(stored: Readonly<Record<string, object>>, drafts: readonly string[], {

		admitted = drafts,
		states = draft => [stating(draft)]

	}: {

		/**
		 * The drafts the allowance admits.
		 */
		readonly admitted?: readonly string[]

		/**
		 * The deltas completing a draft states.
		 */
		readonly states?: (draft: string) => readonly Delta[]

	} = {}) {

		const completed: string[] = []; // filled by the completion stand-in as drafts are completed
		const described: Extraction[] = []; // filled by the allowance stand-in as drafts are offered

		const quota: Allowance = {
			admit: describe => feed => pipe(
				(items(feed))
				(filter(async draft => {

					const extraction = await describe(draft);

					described.push(extraction);

					return admitted.includes(extraction.entry);

				}))
			),
			close: () => {}
		};

		const complete: Task<Entry<string>, Delta> = feed => pipe(
			(items(feed))
			(flat(map(({ draft }) => (completed.push(draft), items(states(draft))))))
		);

		const deltas = await storing(stored, () => pipe(
			(items(drafts.map(draft => ({ hash: "key", draft }))))
			(attend(register({ pipeline, today, known: new Set(["carried"]) }), quota, {
				concurrency: 1, name: draft => draft, id: resource, complete
			}))
			(toArray())
		));

		return { deltas, completed, described };

	}

	it("states only the record changes of the entries not due, completing none", async () => {

		const stored = {
			[filing("unchanged")]: { digest: "key", tried: "2026-11-01", succeeded: "2026-11-01", changes: 0 },
			[filing("cleared")]: { digest: "key", tried: "2026-11-01", succeeded: "2026-11-01", changes: 2 }
		};

		const { deltas, completed, described } = await attending(stored, ["unchanged", "cleared"]);

		expect(deltas.map(([id]) => id)).toEqual([filing("cleared")]);
		expect(completed).toEqual([]);
		expect(described).toEqual([]);

	});

	it("passes the entries due through the allowance, described by name and key", async () => {

		const { completed, described } = await attending({}, ["first", "second"], { admitted: ["second"] });

		expect(described).toEqual([{ entry: "first", current: "key" }, { entry: "second", current: "key" }]);
		expect(completed).toEqual(["second"]);

	});

	it("records the attempt after the deltas of the resource it records", async () => {

		const extra: Delta = delta(`${resource("new")}/extra`, Memory, { id: `${resource("new")}/extra`, source });

		const { deltas } = await attending({}, ["new"], { states: draft => [stating(draft), extra] });

		expect(deltas.map(([id]) => id)).toEqual([resource("new"), extra[0], filing("new")]);
		expect(deltas.map(state).at(-1)).toMatchObject({ tried: today, succeeded: today });

	});

	it("records a drop where the completion states only other resources, passing them on", async () => {

		const other = stating("other");

		const [{ deltas }, messages] = await logged(() => attending({}, ["new"], { states: () => [other] }));

		expect(deltas.map(([id]) => id)).toEqual([resource("other"), filing("new")]);
		expect(deltas.map(state).at(-1)).not.toHaveProperty("succeeded");
		expect(messages).toEqual([expect.stringContaining("<new>")]);

	});

	it("records a drop where the completion states nothing", async () => {

		const { deltas } = await attending({}, ["new"], { states: () => [] });

		expect(deltas.map(([id]) => id)).toEqual([filing("new")]);
		expect(deltas.map(state)).toEqual([{
			id: filing("new"), source, digest: "key", tried: today, changes: 0, failures: 1
		}]);

	});

});

describe("roster()", () => {

	function resource(draft: string): string {
		return `https://data.ec2u.eu/units/${draft}`;
	}

	/**
	 * Runs the roster sink of {@link pipeline} over `drafts`, against a stand-in for the store holding the records
	 * `stored` for {@link source} and keeping the account of what the source had extracted today.
	 *
	 * @returns The outcome of the run, the entries inserted and removed in order, and the calls for the known keys
	 */
	async function running(stored: readonly string[], drafts: readonly string[], {

		force = false,
		along = []

	}: {

		readonly force?: boolean
		readonly along?: readonly Task<string, Delta>[]

	} = {}) {

		const account: object[] = []; // filled as the day's account is replaced, the last entry standing
		const inserted: string[] = []; // filled as the sink commits what it states
		const removed: string[] = [];
		const recalled: string[] = []; // filled as the known keys are asked for

		// ;(cast) a stand-in for the store, listing records, keeping the one account and taking the writes of the sink

		const store = {

			lookup: async ({ entry, shape }: { entry: string, shape: () => unknown }) => (shape(), entry === directory.id
					? { id: directory.id, resources: stored.map(id => ({ id, source })) }
					: { id: entry, ...account.at(-1) }
			),

			insert: async ({ entry, state }: { entry: string, state: object }) => {
				if ( entry.includes("/allowances/") ) { account.push(state); } else { inserted.push(entry); }
			},

			remove: async ({ entry }: { entry: string }) => { removed.push(entry); }

		} as unknown as Store;

		const outcome = await executor(bind(createStore, () => store))(() => pipe(
			(items(drafts))
			(roster<string>({
				pipeline,
				force,
				known: () => (recalled.push("known"), new Set<string>()),
				today,
				concurrency: 1,
				name: draft => draft,
				key: () => "key",
				id: resource,
				complete: feed => pipe(
					(items(feed))
					(map(({ draft }) => delta(resource(draft), Memory, { id: resource(draft), source })))
				),
				along
			}))
		)).then(tally => ({ tally }), (error: unknown) => ({ error }));

		return { outcome, inserted, removed, recalled };

	}

	const drafts = Array.from({ length: 12 }, (_, index) => `unit-${index}`);

	it("completes, records and commits every entry of a source the store does not hold yet", async () => {

		const { outcome, inserted } = await running([], drafts);

		expect(inserted.filter(id => !id.startsWith(source))).toEqual(drafts.map(resource));
		expect(inserted.filter(id => id.startsWith(source)).sort()).toEqual(drafts.map(draft => filing(draft)).sort());
		expect(outcome).toMatchObject({ tally: { insert: 24, remove: 0 } });

	});

	it("commits the first entries of a source already held, then fails the run for the ones refused", async () => {

		const { outcome, inserted } = await running([filing("unit-held"), ...drafts.map(draft => filing(draft))], drafts);

		expect(inserted.filter(id => !id.startsWith(source))).toEqual(drafts.slice(0, 10).map(resource));
		expect(outcome).toMatchObject({ error: expect.any(RangeError) });

	});

	it("retracts the records of the entries the source no longer names", async () => {

		const { removed } = await running(["unit-0", "unit-1", "unit-gone"].map(name => filing(name)), ["unit-0", "unit-1"]);

		expect(removed).toEqual([filing("unit-gone")]);

	});

	it("commits what the tasks running along state about the same drafts", async () => {

		const { inserted } = await running([], ["unit-0"], {
			along: [feed => pipe((items(feed))(map(draft => delta(`${resource(draft)}/along`, Memory, { id: draft, source }))))]
		});

		expect(inserted).toContain(`${resource("unit-0")}/along`);

	});

	it("asks for the known keys once a run, and never under force", async () => {

		expect((await running([], drafts)).recalled).toEqual(["known"]);
		expect((await running([], drafts, { force: true })).recalled).toEqual([]);

	});

});
