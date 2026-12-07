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
import { describe, expect, it } from "vitest";
import { directory, Memories, Memory } from "./index.core.js";
import { delist, listing, recall } from "./records.js";


const source = "https://data.ec2u.eu/pages/units/test";
const url = "https://example.com/page";


/**
 * Runs `task` against a stand-in for the store holding the records `stored`, answering both the listing of the records
 * of {@link source} and the retrieval of a single record.
 */
async function storing<V>(
	stored: Readonly<Record<string, object>>,
	task: () => Promise<V>
): Promise<V> {

	// ;(cast) a stand-in for the store, answering only the two retrievals the records take

	const store = {

		lookup: async ({ entry, shape }: { entry: string, shape: () => unknown }) => (shape(), entry === directory.id
				? { id: directory.id, resources: Object.entries(stored).map(([id, record]) => ({ id, ...record })) }
				: { id: entry, ...stored[entry] }
		)

	} as unknown as Store;

	return executor(bind(createStore, () => store))(task);

}


describe("delist()", () => {

	async function delisting(stored: readonly string[], scanned: readonly string[], retract?: (id: string) => readonly Delta[]) {
		return storing(Object.fromEntries(stored.map(id => [id, { source }])), () => pipe(
			(items(scanned))
			(delist(source, retract))
			(toArray())
		));
	}

	it("retracts the records of the entries the scan no longer names", async () => {

		expect(await delisting(["a", "b", "c"], ["a", "b"])).toEqual([["c", Memory, null]]);

	});

	it("retracts a stale record as told, along with what its entry takes with it", async () => {

		expect(await delisting(["a", "b", "c"], ["a", "b"], id => [[id, Memories, null], [`${id}/event`, Memory, null]]))
			.toEqual([["c", Memories, null], ["c/event", Memory, null]]);

	});

	it("retracts nothing on a scan leaving in place less than half of the records", async () => {

		expect(await delisting(["a", "b", "c", "d", "e"], ["a", "b"])).toEqual([]);

	});

});

describe("recall()", () => {

	it("recalls the records of the source by identifier", async () => {

		const records = await storing({ [url]: { digest: "a", tried: "2026-11-01", changes: 2 } }, () =>
			recall({ source, force: false, known: new Set(), list: listing }).records
		);

		expect(records).toEqual(new Map([
			[url, { id: url, digest: "a", tried: "2026-11-01", changes: 2 }]
		]));

	});

	it("recalls the keys carried over, once known", async () => {

		const known = Promise.resolve(new Set(["a"]));

		expect(await storing({}, () => recall({ source, force: false, known, list: listing }).legacy)).toEqual(new Set(["a"]));

	});

	it("counts the readings held as records or as carried keys, whichever is more", async () => {

		const stored = { [url]: { digest: "a" }, [`${url}/2`]: { digest: "b" } };

		expect(await storing(stored, () => recall({ source, force: false, known: new Set(["a", "b", "c"]), list: listing }).held)).toBe(3);
		expect(await storing(stored, () => recall({ source, force: false, known: new Set(["a"]), list: listing }).held)).toBe(2);

	});

	it("recalls nothing under force", async () => {

		const recalled = await storing({ [url]: { digest: "a" } }, async () => {

			const { records, legacy, held } = recall({ source, force: true, known: new Set(["a"]), list: listing });

			return [await records, await legacy, await held];

		});

		expect(recalled).toEqual([new Map(), new Set(), 0]);

	});

});
