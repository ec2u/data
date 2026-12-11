/*
 * Copyright © 2026 Metreeca srl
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

import { type Feed } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { describe, expect, it } from "vitest";
import { cutoff } from "./cutoff.js";


/**
 * Creates a feed of the given items, then waiting forever, reporting how many items it was drawn for and whether it was
 * closed.
 */
function stalling<V>(values: readonly V[]): {

	readonly feed: Feed<V>,
	readonly drawn: () => number,
	readonly closed: () => boolean

} {

	const draws = { count: 0, closed: false };

	return {

		feed: items((async function* () {

			try {

				for (const value of values) {
					draws.count++;
					yield value;
				}

				await new Promise(() => {});

			} finally {

				draws.closed = true;

			}

		})()),

		drawn: () => draws.count,
		closed: () => draws.closed

	};

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

describe("cutoff()", () => {

	it("should emit the whole feed, in source order, while the signal is not aborted", async () => {

		const values = await items([1, 2, 3])(cutoff(new AbortController().signal))(toArray());

		expect(values).toEqual([1, 2, 3]);

	});

	it("should empty the feed without drawing the source if the signal is already aborted", async () => {

		const source = stalling([1, 2, 3]);

		const values = await source.feed(cutoff(AbortSignal.abort()))(toArray());

		expect(values).toEqual([]);
		expect(source.drawn()).toBe(0);

	});

	it("should stop drawing and close the source once the signal is aborted between items", async () => {

		const controller = new AbortController();
		const source = stalling([1, 2, 3, 4]);

		const feed = source.feed(cutoff(controller.signal))[Symbol.asyncIterator]();

		const first = await feed.next();

		controller.abort();

		const rest = await feed.next();

		expect(first).toEqual({ done: false, value: 1 });
		expect(rest.done).toBe(true);
		expect(source.drawn()).toBe(1);
		expect(source.closed()).toBe(true);

	});

	it("should end at once if the signal is aborted while the source is preparing an item", async () => {

		const source = stalling([1, 2]);

		const values = await source.feed(cutoff(AbortSignal.timeout(50)))(toArray());

		expect(values).toEqual([1, 2]);

	});

});
