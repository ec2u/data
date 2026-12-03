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
import { createStore, type Delta } from "@grafctory/data-store";
import { pipe } from "@grafctory/flow";
import { toArray } from "@grafctory/flow/sinks";
import { bind, executor } from "@grafctory/gear";
import { createFetch } from "@grafctory/http";
import type { Store } from "@grafctory/keep";
import { digest } from "@grafctory/mime-json";
import { configureSync, resetSync } from "@grafctory/tape";
import { describe, expect, it } from "vitest";
import { directory } from "../sync/index.core.js";
import { prober } from "./probe.js";


const today = "2026-11-24";

const pipeline = "/offerings/test";
const source = "https://data.ec2u.eu/pages/offerings/test/probes";
const url = "https://example.com/api/page?code=1";

const id = `${source}/${digest(url)}`;


/**
 * The statuses a source answers with for a page it does not have.
 */
const Absent = [404, 410];

/**
 * The statuses a source answers with when it fails to say whether it has a page, `undefined` standing for no answer.
 */
const Unknown = [429, 500, 503, undefined];


/**
 * Runs `task` against a stand-in for the store listing the answers `stored` and a source answering successive requests
 * with `statuses` in turn, giving no answer at all for an undefined status or once the statuses run out.
 */
async function probing<V>(
	stored: Readonly<Record<string, object>>,
	statuses: readonly Optional<number>[],
	task: () => Promise<V>
): Promise<V> {

	// ;(cast) a stand-in for the store, answering only the listing of records the prober takes

	const store = {

		lookup: async ({ shape }: { shape: () => unknown }) => (shape(), {
			id: directory.id,
			resources: Object.entries(stored).map(([id, record]) => ({ id, ...record }))
		})

	} as unknown as Store;

	const replies = statuses.values(); // drawn from as requests are served

	return executor(
		bind(createStore, () => store),
		bind(createFetch, () => async () => {

			const { value: status } = replies.next();

			if ( status === undefined ) {
				throw new TypeError("fetch failed");
			} else {
				return new Response(null, { status });
			}

		})
	)(task);

}

function state([, , state]: Delta): object {
	return state ?? {};
}

/**
 * Asks once about {@link url} in a run starting from the answers `stored`, the source answering with `status`.
 */
async function asking(stored: Readonly<Record<string, object>>, status: Optional<number>) {
	return probing(stored, [status], async () => {

		const probes = prober({ pipeline, today });

		const answer = await probes.resolves(url);
		const deltas = await pipe((probes.deltas())(toArray()));

		return { answer, deltas: deltas.map(state) };

	});
}


describe("prober()", () => {

	describe("on an answer", () => {

		it("records a page the source confirms", async () => {

			expect(await asking({}, 200)).toEqual({
				answer: true,
				deltas: [{ id, source, digest: "present", tried: today, changes: 0 }]
			});

		});

		it.each(Absent)("records a page the source answers %d for as absent", async status => {

			expect(await asking({}, status)).toEqual({
				answer: false,
				deltas: [{ id, source, digest: "absent", tried: today, changes: 0 }]
			});

		});

		it.each([
			["present", 200, true],
			["absent", 404, false]
		] as const)("states nothing for a %s answer already kept", async (kept, status, answer) => {

			expect(await asking({ [id]: { digest: kept } }, status)).toEqual({ answer, deltas: [] });

		});

		it.each([
			["present", 410, "absent", false],
			["absent", 200, "present", true]
		] as const)("replaces a kept %s answer with a different one", async (kept, status, digest, answer) => {

			expect(await asking({ [id]: { digest: kept } }, status)).toEqual({
				answer,
				deltas: [{ id, source, digest, tried: today, changes: 0 }]
			});

		});

	});

	describe("on a failed request", () => {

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


		it.each(Unknown)("gives no answer on status %s for a page the source never answered about", async status => {

			expect(await asking({}, status)).toEqual({ answer: undefined, deltas: [] });

		});

		it.each(Unknown.flatMap(status => [["present", status, true], ["absent", status, false]] as const))(
			"keeps a %s answer on status %s, stating nothing",
			async (kept, status, answer) => {

				expect(await asking({ [id]: { digest: kept } }, status)).toEqual({ answer, deltas: [] });

			}
		);

		it("logs the failure along with the answer kept", async () => {

			const [, messages] = await logged(() => asking({ [id]: { digest: "present" } }, 503));

			expect(messages).toEqual([expect.stringContaining(`<${url}>`)]);
			expect(messages[0]).toContain("<present>");

		});

	});

	describe("over a run", () => {

		it("asks about an address once, giving everything naming it the same answer", async () => {

			const replies = await probing({}, [200, 503], async () => {

				const probes = prober({ pipeline, today });

				const answers = [
					...await Promise.all([probes.resolves(url), probes.resolves(url)]),
					await probes.resolves(url)
				];

				return { answers, deltas: (await pipe((probes.deltas())(toArray()))).map(state) };

			});

			expect(replies).toEqual({
				answers: [true, true, true],
				deltas: [{ id, source, digest: "present", tried: today, changes: 0 }]
			});

		});

		it("leaves the answers to questions the run did not ask alone", async () => {

			const other = `${source}/other`;

			expect(await asking({ [id]: { digest: "present" }, [other]: { digest: "absent" } }, 200)).toEqual({
				answer: true,
				deltas: []
			});

		});

	});

	describe("over successive runs", () => {

		/**
		 * Asks about {@link url} once a run, starting from no answer kept, the source answering each run with the
		 * matching status, and lists what each run answered and stated.
		 */
		async function runs(...statuses: readonly Optional<number>[]) {

			const { results } = await statuses.reduce<Promise<{
				readonly stored: Readonly<Record<string, object>>
				readonly results: readonly Readonly<{ answer: Optional<boolean>, deltas: readonly object[] }>[]
			}>>(async (previous, status) => {

				const { stored, results } = await previous;
				const result = await asking(stored, status);

				return {
					stored: { ...stored, ...Object.fromEntries(result.deltas.map(delta => [id, delta])) }, // only url is asked
					results: [...results, result]
				};

			}, Promise.resolve({ stored: {}, results: [] }));

			return results;

		}


		it("keeps an answer through a run the source fails, stating it only once", async () => {

			expect(await runs(200, 503, 200)).toEqual([
				{ answer: true, deltas: [{ id, source, digest: "present", tried: today, changes: 0 }] },
				{ answer: true, deltas: [] },
				{ answer: true, deltas: [] }
			]);

		});

	});

});
