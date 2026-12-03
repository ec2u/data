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

import { opt, type Optional } from "@grafctory/core";
import { immutable } from "@grafctory/core/values";
import { createStore, delta, type Delta } from "@grafctory/data-store";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { log } from "@grafctory/tape";
import { allowance } from "../sync/allowance.js";
import { difference } from "../sync/difference.js";
import { filed } from "../sync/index.core.js";
import { day, delist, recall } from "../sync/records.js";
import { assess, attempted, type Standing, standing } from "../sync/verdict.js";
import { createWitness } from "../sync/witness.js";
import { address, listed, Page, Unserved } from "./index.core.js";
import { type Cleaner, type Failed, isRead, type Read, restore } from "./read.js";
import { listing, record } from "./records.js";
import { unpack } from "./snapshot.js";


const logger = log(import.meta.url);


/**
 * What became of a page once judged against its record.
 */
export type Judged<P extends Read> = {

	/**
	 * The changes to the record of the page that need no extraction.
	 */
	readonly deltas: readonly Delta[]

	/**
	 * The page, if its content is to be extracted.
	 */
	readonly page?: P

}

/**
 * The keeper of the page records of a source over a run.
 */
export type Tracker<P extends Read> = {

	/**
	 * Judges a page against its record.
	 *
	 * A page the source failed to serve is no content and no change: its failed request is stated on its record, leaving
	 * the rest of it alone, and nothing is extracted. A page is judged once a run: a scan listing it again states and extracts nothing more.
	 *
	 * @param page The page as read, or the failure of its request
	 * @param id The identifier of the record of the page; defaults to the one named after its address
	 *
	 * @returns A promise resolving to the record changes the reading calls for and, if its content is to be extracted,
	 * the page itself
	 */
	judge(page: P | Failed, id?: string): Promise<Judged<P>>

	/**
	 * Creates a task admitting pages {@link judge | judged} to need extraction while the allowance of the day lasts.
	 *
	 * @returns A task passing on the pages admitted, in the order they come; pages past the allowance are dropped and
	 * left as they stand for a later day
	 */
	admit(): Task<P>

	/**
	 * Records an extraction attempt on a page {@link judge | judged} to need one.
	 *
	 * @param page The page content was extracted from
	 * @param succeeded Whether the extraction yielded what was expected of it
	 * @param id The identifier of the record of the page; defaults to the one named after its address
	 *
	 * @returns The change stating the attempt on the record of the page
	 */
	attempted(page: P, succeeded: boolean, id?: string): Delta

	/**
	 * Creates a task retiring the records of the pages the source no longer lists.
	 *
	 * Draws the whole scan and then retracts the records it never named, unless so many are missing at once that the
	 * scan is more likely to be broken than the source to have been emptied.
	 *
	 * @param along The deltas retracting what a page no longer listed takes with it, given its address, for pages
	 * whose records are named after it; defaults to none
	 *
	 * @returns A task converting the feed of the addresses scanned, or of the identifiers the pages were judged
	 * under, into a feed of deltas retracting stale records, each followed by the deltas `along` states for it
	 */
	delist(along?: (url: string) => readonly Delta[]): Task<string, Delta>

	/**
	 * Closes the run, once it has committed what it was admitted to extract, logging what became of the pages it read.
	 *
	 * @throws {@link !RangeError RangeError} If any page was refused admission, naming how many
	 */
	close(): void

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates the keeper of the page records of a source.
 *
 * One record is kept per page, whatever becomes of the entry extracted from it: a page is compared against its own
 * record alone. The record keeps the page as it was last received, along with the outcome of its recent extractions
 * and a count of the extractions in a row that found it changed since the one before.
 *
 * A page reading as its record states is left alone, and its count of changes starts again from zero. A page reading
 * differently is extracted again, at once for the first two changes in a row, as pages do get edited on consecutive
 * days, and at growing intervals from the third, as a page that never reads the same twice is unstable rather than
 * edited: 1, 2, 4 … 30 days. The second change in a row is logged with the difference between the two readings. A
 * page whose extraction yielded nothing waits 1, 2, 4 … 30 days, doubling with every failure in a row, so a passing
 * failure clears on the next run. A request the source fails to serve leaves the key and the kept page as they were.
 *
 * A page may read differently only because the way pages are read changed. In that case the kept page, read again
 * with `clean`, yields the new key: the record takes the new key, its count of changes starts again from zero, and
 * nothing is extracted. A page with no record whose key is among the `known` ones was read before records were kept:
 * it gets a record carrying that key over, and nothing is extracted from it either.
 *
 * A source the store already holds may have only a small share of its pages extracted in a day, as {@link allowance}
 * states: pages past that share are refused admission and fail the run when it closes, unless an operator lifted the
 * limit. Under `force` every page is extracted afresh, whatever its record states, and without limit.
 *
 * Every page read is shown to the {@link createWitness witness} of the execution, whatever becomes of it next.
 *
 * @param options The options governing how pages are tracked
 * @param options.pipeline The name of the pipe reading the pages, naming them in logs and charged with what it extracts
 * @param options.source The identifier of the source listing the pages, which their records are filed under; defaults
 * to one named after `pipeline`, for pipes with no resource of their own to file their pages under
 * @param options.force Whether every page is extracted afresh; defaults to `false`
 * @param options.clean The cleaner the pages are read with, applied to kept pages to tell a new reading of an
 * unchanged page from a changed one
 * @param options.key The function computing the key of a page as read
 * @param options.known The keys recorded with the entries extracted before records were kept; defaults to none
 * @param options.today The day of the run, as an ISO date; defaults to the current day
 *
 * @returns The tracker of the pages of `source`
 *
 * @throws {@link !Error Error} If no execution is running, as the store and the witness are resolved with the tracker
 */
export function tracker<P extends Read>({

	pipeline,
	source = filed(pipeline),

	force = false,

	clean,
	key,

	known = new Set<string>(),

	today = day()

}: {

	readonly pipeline: string
	readonly source?: string

	readonly force?: boolean

	readonly clean: Cleaner
	readonly key: (page: P) => string

	readonly known?: ReadonlySet<string> | Promise<ReadonlySet<string>>

	readonly today?: string

}): Tracker<P> {

	const store = service(createStore);
	const witness = service(createWitness);

	const { records, legacy, held } = recall({ source, force, known, list: listing });

	const quota = allowance({ source: pipeline, stored: held });

	const admitted = new Map<string, Standing & { readonly key: string }>();

	const judged = new Set<string>(); // filled as pages go by: a scan may list a page more than once

	const counts = { // mutated as pages go by, to account for the run when it closes
		read: 0, repeated: 0, unchanged: 0, carried: 0, rekeyed: 0, waiting: 0, changed: 0, failed: 0, extracted: 0, dropped: 0
	};


	return {

		async judge(page, id = listed(page.url)) {

			if ( judged.has(id) ) {

				counts.repeated++;

				return { deltas: [] };

			} else {

				judged.add(id);

				return isRead(page) ? reading(page, id) : { deltas: [failed(page, id)] };

			}

		},

		admit() {
			return quota.admit(page => ({ entry: page.url, current: key(page) }));
		},

		attempted(page, succeeded, id = listed(page.url)) {

			const { key: current, ...carried } = admitted.get(id) ?? { key: key(page), changes: 0, failures: 0 };

			if ( succeeded ) {

				counts.extracted++;

			} else {

				counts.dropped++;

				logger.warning`page <${page.url}> of <${pipeline}> yielded no entry: left to a later run`;

			}

			return record(id, source, current, attempted(carried, succeeded, today), page.snapshot);

		},

		delist(along = () => []) {
			return ids => pipe(
				(items(ids))
				(map(listed)) // scanned addresses name their records as the tracker does
				(delist(source, id => [delta(id, Page, null), ...along(address(id))]))
			);
		},

		close() {

			logger.info`pages of <${pipeline}>: ${Object.entries(counts).map(([name, count]) => `${count} ${name}`).join(", ")}`;

			quota.close();

		}

	};


	async function reading(page: P, id: string): Promise<Judged<P>> {

		counts.read++;

		const current = key(page);
		const stored = (await records).get(id);

		witness({
			pipeline,
			id,
			name: page.url,
			key: current,
			...(stored?.digest === undefined ? {} : { recorded: stored.digest }),
			document: page.document,
			kept: async () => opt(await kept(id, page), before => ({ key: key(before), document: before.document }))
		});

		const verdict = assess(stored, current, today);

		if ( verdict === "waiting" ) {

			counts.waiting++;

			logger.info`page <${page.url}> of <${pipeline}> left waiting: last tried on <${stored?.tried ?? "no day"}> after <${
				stored?.failures ?? 0
			}> failures and <${stored?.changes ?? 0}> changes in a row`;

			return { deltas: [] };

		} else if ( verdict === "current" ) {

			counts.unchanged++;

			// written only to complete a record kept before pages were, or to clear what the reading disproves

			const stale = stored?.size === undefined || (stored.changes ?? 0) > 0 || stored.outcome !== undefined;

			return { deltas: stale ? [record(id, source, current, { ...stored, changes: 0 }, page.snapshot)] : [] };

		} else if ( verdict === "new" && (await legacy).has(current) ) {

			counts.carried++;

			return { deltas: [record(id, source, current, { changes: 0 }, page.snapshot)] };

		} else if ( verdict === "changed" && await rekeyed(id, page, current) ) {

			counts.rekeyed++;

			// the changes counted so far were the cleaning's, not the page's

			return { deltas: [record(id, source, current, { ...stored, changes: 0 }, page.snapshot)] };

		} else {

			const carried = standing(verdict, stored);

			if ( verdict === "changed" ) { counts.changed++; }

			if ( verdict === "changed" && carried.changes === 2 ) { await report(id, page); }

			admitted.set(id, { key: current, ...carried });

			return { deltas: [], page };

		}

	}

	function failed({ failure: { outcome, status } }: Failed, id: string): Delta {

		counts.failed++;

		return delta(id, Unserved, immutable({
			id,
			source,
			asked: today,
			outcome: status === undefined ? outcome : `${outcome} ${status}`
		}));

	}

	/**
	 * Reads the page as it was kept with the cleaner in use now; `undefined` if no page was kept or it yields nothing.
	 */
	async function kept(id: string, page: P): Promise<Optional<P>> {

		const copy = await store.lookup({
			entry: id,
			shape: Page,
			model: { content: {}, location: {}, media: {} }
		});

		if ( copy?.content === undefined || copy.location === undefined ) {

			return undefined;

		} else {

			const snapshot = immutable({
				location: copy.location,
				...(copy.media === undefined ? {} : { media: copy.media }),
				body: unpack(copy.content)
			});

			const document = await restore(clean, snapshot);

			return document === undefined ? undefined : { ...page, snapshot, document };

		}

	}

	async function rekeyed(id: string, page: P, current: string): Promise<boolean> {

		const before = await kept(id, page);

		return before !== undefined && key(before) === current;

	}

	async function report(id: string, page: P): Promise<void> {

		const before = await kept(id, page);

		if ( before === undefined ) {

			logger.warning`page <${page.url}> of <${pipeline}> changed twice in a row`;

		} else {

			logger.warning`page <${page.url}> of <${pipeline}> changed twice in a row:\n${
				difference(before.document, page.document)
			}`;

		}

	}

}

