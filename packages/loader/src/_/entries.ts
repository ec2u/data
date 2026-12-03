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

import { immutable } from "@grafctory/core/values";
import { delta, type Delta } from "@grafctory/data-store";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { filter, flat, fork, map, tee } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { digest } from "@grafctory/mime-json";
import { log } from "@grafctory/tape";
import type { Allowance } from "./allowance.js";
import { filed, Page } from "./index.js";
import { assess, recall, type Stored, streak } from "./track.js";
import { createWitness } from "./witness.js";


const logger = log(import.meta.url);


/**
 * An entry read from a source record, along with the key it is judged by.
 */
export type Entry<D> = {

	readonly hash: string
	readonly draft: D

}

/**
 * What became of an entry once judged against its record.
 */
export type Weighed = {

	/**
	 * The changes to the record of the entry that need no completion.
	 */
	readonly deltas: readonly Delta[]

	/**
	 * Whether the entry is to be completed.
	 */
	readonly due: boolean

}

/**
 * The keeper of the records of the entries a pipe reads from source records rather than from pages, over a run.
 */
export type Roster = {

	/**
	 * The identifier of the source the records are filed under.
	 */
	readonly source: string

	/**
	 * The number of entries the store holds for the pipe, whether as records or, for entries completed before records
	 * were kept, as the keys stored with their resources; zero under `force`.
	 */
	readonly held: Promise<number>

	/**
	 * Names the record of an entry.
	 *
	 * @param entry The name the source lists the entry under
	 *
	 * @returns The identifier of the record of `entry`
	 */
	filing(entry: string): string

	/**
	 * Judges an entry against its record.
	 *
	 * An entry is judged once a run: listed again, it states nothing more and is not due, and is named in the log if
	 * it reads differently from the first listing, as the source then holds two entries under one name.
	 *
	 * @param entry The name the source lists the entry under
	 * @param key The key of the entry as read now
	 *
	 * @returns A promise resolving to the record changes the reading calls for and to whether the entry is due
	 *
	 * @throws {@link !Error Error} If no execution is running, as the reading is shown to the witness of the execution
	 */
	judge(entry: string, key: string): Promise<Weighed>

	/**
	 * Records an attempt at completing an entry {@link judge | judged} to be due.
	 *
	 * A failed attempt is named in the log, and the entry waits before it is completed again.
	 *
	 * @param entry The name the source lists the entry under
	 * @param key The key of the entry as read now
	 * @param succeeded Whether the completion stated the resource the entry stands for
	 *
	 * @returns The change stating the attempt on the record of the entry
	 */
	attempted(entry: string, key: string, succeeded: boolean): Delta

	/**
	 * Closes the run, logging how many of the entries it read came to each outcome.
	 */
	close(): void

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates the keeper of the records of the entries a pipe reads from source records.
 *
 * One record is kept per entry, whatever becomes of it: the same record kept for a source page, with no page to keep.
 * The record is private bookkeeping of the loader, kept apart from the resource the entry stands for.
 *
 * An entry reading as its record states is left alone. One reading differently is completed again, as a page reading
 * differently is extracted again: at once for the first two changes in a row and at growing intervals from the third.
 *
 * Every attempt at completing an entry is recorded, whatever its outcome. An entry whose completion failed waits 1,
 * 2, 4 … 30 days, doubling with every failure in a row, so a passing failure clears on the next run and an entry
 * dropped time after time stops costing a model call on every run. Under `force` the records are ignored when entries
 * are judged, so every entry is completed afresh, but each attempt is still recorded as usual.
 *
 * An entry with no record whose key is among the `known` ones was completed before records were kept: it gets a record
 * carrying that key over, and is not completed again, so the first run keeping records completes nothing a second time.
 *
 * Every entry judged is shown to the {@link createWitness witness} of the execution, whatever becomes of it next.
 *
 * @param options The options governing how entries are tracked
 * @param options.pipeline The name of the pipe reading the entries, which their records are filed under
 * @param options.force Whether every entry is completed afresh; defaults to `false`
 * @param options.known The keys stored with the resources completed before records were kept; defaults to none
 * @param options.today The day of the run, as an ISO date; defaults to the current day
 *
 * @returns The roster of the entries of `pipeline`
 *
 * @throws {@link !Error Error} If no execution is running and `force` is not set, as the records are looked up at once
 */
export function roster({

	pipeline,

	force = false,

	known = new Set<string>(),

	today = new Date().toISOString().slice(0, 10)

}: {

	readonly pipeline: string

	readonly force?: boolean

	readonly known?: ReadonlySet<string> | Promise<ReadonlySet<string>>

	readonly today?: string

}): Roster {

	const source = filed(pipeline);

	const { records, legacy, held } = recall({ source, force, known });

	const admitted = new Map<string, { readonly changes: number, readonly failures: number, readonly crawled?: string }>();

	const judged = new Map<string, string>(); // filled as entries go by: a source may list an entry more than once

	const counts = { // mutated as entries go by, to account for the run when it closes
		read: 0, repeated: 0, unchanged: 0, carried: 0, waiting: 0, changed: 0, completed: 0, dropped: 0
	};


	return {

		source,

		held,

		filing,

		async judge(entry, key) {

			const id = filing(entry);

			if ( judged.has(id) ) {

				counts.repeated++;

				if ( judged.get(id) !== key ) { // two entries under one name: the source states only the first
					logger.warning`entry <${entry}> of <${pipeline}> listed again with other content: left out`;
				}

				return { deltas: [], due: false };

			} else {

				judged.set(id, key);

				return reading(entry, key, id);

			}

		},

		attempted(entry, key, succeeded) {

			const id = filing(entry);
			const { changes, failures, crawled } = admitted.get(id) ?? { changes: 0, failures: 0 };

			if ( succeeded ) {

				counts.completed++;

			} else {

				counts.dropped++;

				logger.warning`entry <${entry}> of <${pipeline}> was dropped on completion: left to a later run`;

			}

			// a dropped entry keeps the day of its last success, so it waits before it is completed again

			return record(id, key, {
				changes, fetched: today, crawled: succeeded ? today : crawled, failures: succeeded ? 0 : failures+1
			});

		},

		close() {
			logger.info`entries of <${pipeline}>: ${Object.entries(counts).map(([name, count]) => `${count} ${name}`).join(", ")}`;
		}

	};


	async function reading(entry: string, key: string, id: string): Promise<Weighed> {

		counts.read++;

		const stored = (await records).get(id);

		service(createWitness)({
			pipeline, id, name: entry, key, ...(stored?.digest === undefined ? {} : { recorded: stored.digest })
		}); // resolved here rather than with the roster, which `force` lets be created outside an execution

		const verdict = assess(stored, key, today);

		if ( verdict === "waiting" ) {

			counts.waiting++;

			logger.info`entry <${entry}> of <${pipeline}> left waiting: last tried on <${stored?.fetched ?? "no day"}> after <${
				stored?.failures ?? 0
			}> failures and <${stored?.changes ?? 0}> changes in a row`;

			return { deltas: [], due: false };

		} else if ( verdict === "current" ) {

			counts.unchanged++;

			// written only to clear a count of changes the reading disproves

			return { deltas: (stored?.changes ?? 0) > 0 ? [record(id, key, { ...stored, changes: 0 })] : [], due: false };

		} else if ( verdict === "new" && (await legacy).has(key) ) {

			counts.carried++;

			return { deltas: [record(id, key, { changes: 0 })], due: false };

		} else {

			const changes = streak(verdict, stored);

			if ( verdict === "changed" && changes === 2 ) { // no copy of an entry is kept to tell what changed
				logger.warning`entry <${entry}> of <${pipeline}> changed twice in a row`;
			}

			if ( verdict === "changed" ) { counts.changed++; }

			admitted.set(id, {
				changes, failures: stored?.failures ?? 0,
				...(stored?.crawled === undefined ? {} : { crawled: stored.crawled })
			});

			return { deltas: [], due: true };

		}

	}


	function filing(entry: string): string {
		return `${source}/${digest(entry)}`;
	}

	function record(id: string, key: string, { changes, failures, fetched, crawled }: Stored): Delta {
		return delta(id, Page, immutable({

			id,
			source,

			digest: key,

			...(fetched === undefined ? {} : { fetched }),
			...(crawled === undefined ? {} : { crawled }),

			changes: changes ?? 0,
			...(failures === undefined || failures === 0 ? {} : { failures })

		}));
	}

}

/**
 * Creates a task completing the entries their records call for.
 *
 * Every entry is judged against its record with `entries`, and the record changes a reading alone calls for are passed
 * on. The entries due are admitted through `quota` and completed each on its own. An attempt succeeds if it states the
 * resource the entry stands for, and whatever else it states is passed on even if that resource was dropped. The change
 * recording an attempt comes last, so a run cut short never leaves a record claiming a resource that was not stated.
 *
 * @param entries The roster the entries are judged and recorded with
 * @param quota The allowance the entries due are admitted to completion through
 * @param options The options governing how entries are completed
 * @param options.concurrency The most entries completed at the same time
 * @param options.name The function computing the name the source lists a draft under
 * @param options.id The function computing the identifier of the resource a draft stands for
 * @param options.complete The task completing entries into the deltas stating their resources and whatever they name
 *
 * @returns A task converting a feed of entries into the deltas stating the resources and record changes they call for
 */
export function attend<D>(entries: Roster, quota: Allowance, {

	concurrency,

	name,
	id,

	complete

}: {

	readonly concurrency: number

	readonly name: (draft: D) => string
	readonly id: (draft: D) => string

	readonly complete: Task<Entry<D>, Delta>

}): Task<Entry<D>, Delta> {

	return feed => pipe(
		(items(feed))
		(map(async entry => ({ entry, ...await entries.judge(name(entry.draft), entry.hash) })))
		(tee(
			judged => pipe( // what a reading settles about the record of its entry with no completion
				(items(judged))
				(flat(map(({ deltas }) => items(deltas))))
			),
			judged => pipe(
				(items(judged))
				(filter(({ due }) => due))
				(map(({ entry }) => entry))
				(quota.admit(({ hash, draft }) => ({ entry: name(draft), current: hash })))
				(fork(concurrency, due => pipe(
					(items(due))
					(flat(map(async entry => items(await attempt(entry)))))
				)))
			)
		))
	);


	async function attempt(entry: Entry<D>): Promise<readonly Delta[]> {

		const deltas = await pipe(
			(items([entry]))
			(complete)
			(toArray())
		);

		const resource = id(entry.draft);

		// what the entry names besides its own resource may be stated even where that resource was dropped

		// recorded last, so a run cut short never leaves a record claiming a resource that was not stated

		return [
			...deltas,
			entries.attempted(name(entry.draft), entry.hash, deltas.some(([stated]) => stated === resource))
		];

	}

}
