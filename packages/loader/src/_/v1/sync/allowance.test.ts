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

import { createStore } from "@grafctory/data-store";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { map } from "@grafctory/flow/tasks";
import { bind, executor } from "@grafctory/gear";
import type { Store } from "@grafctory/keep";
import { describe, expect, it, vi } from "vitest";
import { type Allowance, allowance, type Ledger, unlimited } from "./allowance.js";


function entries(count: number): readonly string[] {
	return Array.from({ length: count }, (_, index) => `https://example.com/${index}`);
}

/**
 * Creates a ledger kept in memory, opening on what was `spent` earlier in the day.
 */
function book(spent = 0): Ledger & { readonly entered: () => readonly number[] } {

	const entered: number[] = []; // the counts recorded, in order, as a store would receive them

	return {
		spent: async () => entered.at(-1) ?? spent,
		spend: async count => { entered.push(count); },
		entered: () => entered
	};

}

async function admitted(allowance: Allowance, offered: readonly string[]): Promise<readonly string[]> {
	return pipe(
		(items(offered))
		(allowance.admit(entry => ({ entry, current: "key" })))
		(toArray())
	);
}


describe("allowance()", () => {

	describe("sources the store holds", () => {

		it("admits at most 10 entries of a small source", async () => {

			const limited = allowance({ source: "small", stored: 100, ledger: book() });

			expect(await admitted(limited, entries(25))).toEqual(entries(25).slice(0, 10));

		});

		it("admits at most 10% of the entries of a large source", async () => {

			const limited = allowance({ source: "large", stored: 1000, ledger: book() });

			expect(await admitted(limited, entries(150))).toHaveLength(100);

		});

		it("rounds the share up to a whole entry", async () => {

			const limited = allowance({ source: "large", stored: 201, ledger: book() });

			expect(await admitted(limited, entries(25))).toHaveLength(21);

		});

		it("admits everything it is offered within the limit", async () => {

			const limited = allowance({ source: "small", stored: 100, ledger: book() });

			expect(await admitted(limited, entries(10))).toEqual(entries(10));
			expect(() => limited.close()).not.toThrow();

		});

		it("fails on closing if any entry was refused, naming how many", async () => {

			const limited = allowance({ source: "small", stored: 100, ledger: book() });

			await admitted(limited, entries(25));

			expect(() => limited.close()).toThrow(RangeError);
			expect(() => limited.close()).toThrow(/<small>.*15 entries/);

		});

		it("draws the feed to its end past the allowance", async () => {

			const limited = allowance({ source: "small", stored: 100, ledger: book() });
			const described = vi.fn((entry: string) => ({ entry, current: "key" }));

			await pipe(
				(items(entries(25)))
				(limited.admit(described))
				(toArray())
			);

			expect(described).toHaveBeenCalledTimes(25);

		});

		it("counts the entries stored once they are known", async () => {

			const limited = allowance({ source: "large", stored: Promise.resolve(1000), ledger: book() });

			expect(await admitted(limited, entries(150))).toHaveLength(100);

		});

	});

	describe("the day's account", () => {

		it("enters every admitted entry before passing it on", async () => {

			const ledger = book();

			await admitted(allowance({ source: "small", stored: 100, ledger }), entries(3));

			expect(ledger.entered()).toEqual([1, 2, 3]);

		});

		it("admits what earlier runs of the day left of the allowance", async () => {

			const ledger = book(4);

			expect(await admitted(allowance({ source: "small", stored: 100, ledger }), entries(25))).toHaveLength(6);
			expect(ledger.entered().at(-1)).toBe(10);

		});

		it("admits nothing on a second run once the allowance is spent", async () => {

			const ledger = book();

			const first = allowance({ source: "small", stored: 100, ledger });
			const retry = allowance({ source: "small", stored: 100, ledger });

			expect(await admitted(first, entries(25))).toHaveLength(10);
			expect(await admitted(retry, entries(25))).toEqual([]);

			expect(() => retry.close()).toThrow(RangeError);

		});

		it("admits nothing after a run cut short before closing", async () => {

			const ledger = book();

			await admitted(allowance({ source: "small", stored: 100, ledger }), entries(25)); // never closed

			expect(await admitted(allowance({ source: "small", stored: 100, ledger }), entries(25))).toEqual([]);

		});

		it("counts what another run spent while this one was going on", async () => {

			const ledger = book();
			const limited = allowance({ source: "small", stored: 100, ledger });

			const extracted = await pipe(
				(items(entries(25)))
				(limited.admit(entry => ({ entry, current: "key" })))
				(map(async entry => { // another run spends the rest of the day's allowance after the third entry

					if ( entry === entries(25)[2] ) { await ledger.spend(10); }

					return entry;

				}))
				(toArray())
			);

			expect(extracted).toEqual(entries(25).slice(0, 3));
			expect(() => limited.close()).toThrow(RangeError);

		});

		it("admits nothing if more than the allowance was spent", async () => {

			const limited = allowance({ source: "small", stored: 100, ledger: book(40) });

			expect(await admitted(limited, entries(3))).toEqual([]);

		});

	});

	describe("the account kept in the store", () => {

		it("records each admitted entry under a shape the store can resolve", async () => {

			const inserted: unknown[] = [];

			// ;(cast) a stand-in for the store, answering only the two calls the account makes

			const store = {
				lookup: async ({ shape }: { shape: () => unknown }) => (shape(), undefined),
				insert: async ({ shape, state }: { shape: () => unknown, state: unknown }) => (shape(), inserted.push(state))
			} as unknown as Store;

			const extracted = await executor(bind(createStore, () => store))(() =>
				admitted(allowance({ source: "small", stored: 100 }), entries(2))
			);

			expect(extracted).toHaveLength(2);
			expect(inserted).toMatchObject([{ spent: 1 }, { spent: 1 }]); // the stand-in never reads back what it wrote

		});

	});

	describe("sources the store does not hold yet", () => {

		it("admits a first harvest whole, keeping no account of it", async () => {

			const ledger = book();
			const first = allowance({ source: "new", stored: 0, ledger });

			expect(await admitted(first, entries(500))).toHaveLength(500);
			expect(() => first.close()).not.toThrow();

			expect(ledger.entered()).toEqual([]);

		});

	});

	describe("lifted runs", () => {

		it("admits everything while an operator lifted the limit", async () => {

			const offered = entries(25);

			const extracted = await unlimited(async () => {

				const lifted = allowance({ source: "small", stored: 100, ledger: book(10) });
				const extracted = await admitted(lifted, offered);

				lifted.close();

				return extracted;

			});

			expect(extracted).toEqual(offered);

		});

		it("keeps no account of a lifted run", async () => {

			const ledger = book();

			await unlimited(async () => admitted(allowance({ source: "small", stored: 100, ledger }), entries(25)));

			expect(ledger.entered()).toEqual([]);

		});

		it("limits again once the lifted run is over", async () => {

			await unlimited(async () => undefined);

			expect(await admitted(allowance({ source: "small", stored: 100, ledger: book() }), entries(25)))
				.toHaveLength(10);

		});

		it("leaves runs going on at the same time limited", async () => {

			const [lifted, limited] = await Promise.all([
				unlimited(async () => admitted(allowance({ source: "one", stored: 100, ledger: book() }), entries(25))),
				admitted(allowance({ source: "other", stored: 100, ledger: book() }), entries(25))
			]);

			expect(lifted).toHaveLength(25);
			expect(limited).toHaveLength(10);

		});

	});

});
