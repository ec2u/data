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

import type { Delta } from "@grafctory/data-store";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { filter, flat, fork, map, tee } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { log } from "@grafctory/tape";
import { type Allowance, allowance } from "./allowance.js";
import { day, delist, entered, filed, listing, recall, record } from "./records.js";
import { assess, attempted, type Standing, standing } from "./verdict.js";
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
 * How the entries of a source are completed.
 */
export type Completion<D> = {

	/**
	 * The most entries completed at the same time.
	 */
	readonly concurrency: number

	/**
	 * Computes the name the source lists a draft under.
	 */
	readonly name: (draft: D) => string

	/**
	 * Computes the identifier of the resource a draft stands for.
	 */
	readonly id: (draft: D) => string

	/**
	 * The task completing entries into the deltas stating their resources and whatever they name.
	 */
	readonly complete: Task<Entry<D>, Delta>

}

/**
 * The keeper of the entries a pipe reads from its source, over a run.
 */
export type Roster = {

	/**
	 * Creates a task completing the entries their records call for, while the allowance of the day lasts.
	 *
	 * An attempt succeeds if it states the resource the entry stands for, and whatever else it states is passed on even
	 * if that resource was dropped. The change recording an attempt comes last, so a run cut short never leaves a record
	 * claiming a resource that was not stated. Entries past the allowance are left as they stand for a later day.
	 *
	 * @typeParam D The type of the drafts the entries carry
	 *
	 * @param completion How the entries are completed
	 *
	 * @returns A task converting a feed of entries into the deltas stating the resources and record changes they call for
	 */
	attend<D>(completion: Completion<D>): Task<Entry<D>, Delta>

	/**
	 * Creates a task retiring the records of the entries the source no longer lists.
	 *
	 * Draws the whole scan and then retracts the records it never named, unless so many are missing at once that the
	 * scan is more likely to be broken than the source to have been emptied.
	 *
	 * @returns A task converting the feed of the names the source lists its entries under into a feed of deltas
	 * retracting stale records
	 */
	delist(): Task<string, Delta>

	/**
	 * Closes the run, once it has committed what it was admitted to complete, logging what became of its entries.
	 *
	 * @throws {@link !RangeError RangeError} If any entry was refused admission, naming how many
	 */
	close(): void

}

/**
 * The keeper of the records of the entries a pipe reads from its source, over a run.
 */
export type Register = {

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
 * Creates the keeper of the entries a pipe reads from its source.
 *
 * Each entry is judged against a private record of the loader, as {@link register} states, so that only an entry
 * reading differently from the last time it was completed is completed again, at the cost of a model call. A source
 * the store already holds may have only a small share of its entries completed in a day, as {@link allowance} states:
 * entries past that share are refused and fail the run when it closes, unless an operator lifted the limit.
 *
 * @param options The options governing how entries are tracked
 * @param options.pipeline The name of the pipe reading the entries, which their records are filed under
 * @param options.force Whether every entry is completed afresh, without limit; defaults to `false`
 * @param options.known The keys stored with the resources completed before records were kept; defaults to none
 * @param options.today The day of the run, as an ISO date; defaults to the current day
 *
 * @returns The roster of the entries of `pipeline`
 *
 * @throws {@link !Error Error} If no execution is running, as the account of the day is kept in the store
 */
export function roster(options: {

	readonly pipeline: string

	readonly force?: boolean

	readonly known?: ReadonlySet<string> | Promise<ReadonlySet<string>>

	readonly today?: string

}): Roster {

	const entries = register(options);

	const quota = allowance({ source: options.pipeline, stored: entries.held });

	return {

		attend(completion) {
			return attend(entries, quota, completion);
		},

		delist() {
			return names => pipe(
				(items(names))
				(map(entries.filing))
				(delist(entries.source))
			);
		},

		close() {

			entries.close();
			quota.close();

		}

	};

}

/**
 * Creates the keeper of the records of the entries a pipe reads from its source.
 *
 * One record is kept per entry, whatever becomes of it. The record is private bookkeeping of the loader, kept apart
 * from the resource the entry stands for.
 *
 * An entry reading as its record states is left alone, and its count of changes starts again from zero. One reading
 * differently is completed again, at once for the first two changes in a row, as entries do get edited on consecutive
 * days, and at growing intervals from the third, as an entry that never reads the same twice is unstable rather than
 * edited: 1, 2, 4 … 30 days.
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
 * @returns The register of the entries of `pipeline`
 *
 * @throws {@link !Error Error} If no execution is running and `force` is not set, as the records are looked up at once
 */
export function register({

	pipeline,

	force = false,

	known = new Set<string>(),

	today = day()

}: {

	readonly pipeline: string

	readonly force?: boolean

	readonly known?: ReadonlySet<string> | Promise<ReadonlySet<string>>

	readonly today?: string

}): Register {

	const source = filed(pipeline);

	const { records, legacy, held } = recall({ source, force, known, list: listing });

	const admitted = new Map<string, Standing>();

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
			const carried = admitted.get(id) ?? { changes: 0, failures: 0 };

			if ( succeeded ) {

				counts.completed++;

			} else {

				counts.dropped++;

				logger.warning`entry <${entry}> of <${pipeline}> was dropped on completion: left to a later run`;

			}

			return record(id, source, key, attempted(carried, succeeded, today));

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
		}); // resolved here rather than with the register, which `force` lets be created outside an execution

		const verdict = assess(stored, key, today);

		if ( verdict === "waiting" ) {

			counts.waiting++;

			logger.info`entry <${entry}> of <${pipeline}> left waiting: last tried on <${stored?.tried ?? "no day"}> after <${
				stored?.failures ?? 0
			}> failures and <${stored?.changes ?? 0}> changes in a row`;

			return { deltas: [], due: false };

		} else if ( verdict === "current" ) {

			counts.unchanged++;

			// written only to clear a count of changes the reading disproves

			return {
				deltas: (stored?.changes ?? 0) > 0 ? [record(id, source, key, { ...stored, changes: 0 })] : [],
				due: false
			};

		} else if ( verdict === "new" && (await legacy).has(key) ) {

			counts.carried++;

			return { deltas: [record(id, source, key, { changes: 0 })], due: false };

		} else {

			const carried = standing(verdict, stored);

			if ( verdict === "changed" && carried.changes === 2 ) { // no copy of an entry is kept to tell what changed
				logger.warning`entry <${entry}> of <${pipeline}> changed twice in a row`;
			}

			if ( verdict === "changed" ) { counts.changed++; }

			admitted.set(id, carried);

			return { deltas: [], due: true };

		}

	}


	function filing(entry: string): string {
		return entered(source, entry);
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
 * @param entries The register the entries are judged and recorded with
 * @param quota The allowance the entries due are admitted to completion through
 * @param completion How the entries are completed
 *
 * @returns A task converting a feed of entries into the deltas stating the resources and record changes they call for
 */
export function attend<D>(entries: Register, quota: Allowance, {

	concurrency,

	name,
	id,

	complete

}: Completion<D>): Task<Entry<D>, Delta> {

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
