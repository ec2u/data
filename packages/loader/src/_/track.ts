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
import { createStore, delta, type Delta, lookup, retire } from "@grafctory/data-store";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toMap } from "@grafctory/flow/sinks";
import { flat, map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { log } from "@grafctory/tape";
import { listed, Page, pages, Pages, Request } from "./index.js";
import { type Cleaner, type Failed, isRead, type Read, restore } from "./read.js";
import { pack, unpack } from "./snapshot.js";
import { createWitness } from "./witness.js";


const logger = log(import.meta.url);


/**
 * The most days a page waits before content is extracted from it again.
 */
const Limit = 30;

/**
 * The smallest fraction of the page records of a source a single run must leave in place.
 */
const Survival = 0.5;

/**
 * The most lines of each side a reported difference states.
 */
const Lines = 20;

/**
 * The most characters of a line a reported difference states.
 */
const Width = 200;


/**
 * What the record of a page, or of an entry read from a source record, states about its past readings.
 */
export type Stored = {

	readonly digest?: string
	readonly fetched?: string
	readonly crawled?: string
	readonly changes?: number
	readonly failures?: number
	readonly size?: number
	readonly outcome?: string

}

/**
 * What a reading of a page calls for, given its record.
 *
 * - `new`: the page was never read, so its content is extracted
 * - `current`: the page reads as it did when its content was last extracted, so nothing is extracted
 * - `retry`: the page reads the same, but its last extraction failed long enough ago to be tried again
 * - `changed`: the page reads differently, and may be extracted again by now
 * - `waiting`: the page is to be left alone for now, as its extraction keeps failing or it keeps changing
 */
export type Verdict = "new" | "current" | "retry" | "changed" | "waiting";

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
	 * The number of pages the store holds for the source, whether as records or, for pages read before records were
	 * kept, as the keys carried over from the entries extracted from them; zero under `force`.
	 */
	readonly held: Promise<number>

	/**
	 * Judges a page against its record.
	 *
	 * A page the source failed to serve is no content and no change: its failed request is {@link failed | recorded}
	 * and nothing is extracted. A page is judged once a run: a scan listing it again states and extracts nothing more.
	 *
	 * @param page The page as read, or the failure of its request
	 * @param id The identifier of the record of the page; defaults to the one named after its address
	 *
	 * @returns A promise resolving to the record changes the reading calls for and, if its content is to be extracted,
	 * the page itself
	 */
	judge(page: P | Failed, id?: string): Promise<Judged<P>>

	/**
	 * Records a request the source failed to serve.
	 *
	 * @param failed The page asked for and the failure of its request
	 * @param id The identifier of the record of the page; defaults to the one named after its address
	 *
	 * @returns The change stating the failed request on the record of the page, leaving the rest of it alone
	 */
	failed(failed: Failed, id?: string): Delta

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
	 * Closes the run, logging what became of the pages it read.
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
 * Under `force` every page is extracted afresh, whatever its record states.
 *
 * Every page read is shown to the {@link createWitness witness} of the execution, whatever becomes of it next.
 *
 * @param options The options governing how pages are tracked
 * @param options.source The identifier of the source listing the pages, which their records are filed under
 * @param options.pipeline The name of the pipe reading the pages, naming them in logs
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

	source,
	pipeline,

	force = false,

	clean,
	key,

	known = new Set<string>(),

	today = new Date().toISOString().slice(0, 10)

}: {

	readonly source: string
	readonly pipeline: string

	readonly force?: boolean

	readonly clean: Cleaner
	readonly key: (page: P) => string

	readonly known?: ReadonlySet<string> | Promise<ReadonlySet<string>>

	readonly today?: string

}): Tracker<P> {

	const store = service(createStore);
	const witness = service(createWitness);

	const { records, legacy, held } = recall({ source, force, known });

	const admitted = new Map<string, {
		readonly key: string, readonly changes: number, readonly failures: number, readonly crawled?: string
	}>();

	const judged = new Set<string>(); // filled as pages go by: a scan may list a page more than once

	const counts = { // mutated as pages go by, to account for the run when it closes
		read: 0, repeated: 0, unchanged: 0, carried: 0, rekeyed: 0, waiting: 0, changed: 0, failed: 0, extracted: 0, dropped: 0
	};


	return {

		held,

		async judge(page, id = listed(page.url)) {

			if ( judged.has(id) ) {

				counts.repeated++;

				return { deltas: [] };

			} else {

				judged.add(id);

				return isRead(page) ? reading(page, id) : { deltas: [failed(page, id)] };

			}

		},

		failed,

		attempted(page, succeeded, id = listed(page.url)) {

			const { key: current, changes, failures, crawled } = admitted.get(id) ?? { key: key(page), changes: 0, failures: 0 };

			if ( succeeded ) {

				counts.extracted++;

			} else {

				counts.dropped++;

				logger.warning`page <${page.url}> of <${pipeline}> yielded no entry: left to a later run`;

			}

			// a page yielding nothing keeps the day of its last success and counts the failure, so it waits before it is
			// extracted again

			return record(id, page, current, {
				changes, fetched: today, crawled: succeeded ? today : crawled, failures: succeeded ? 0 : failures+1
			});

		},

		close() {
			logger.info`pages of <${pipeline}>: ${Object.entries(counts).map(([name, count]) => `${count} ${name}`).join(", ")}`;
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

			logger.info`page <${page.url}> of <${pipeline}> left waiting: last tried on <${stored?.fetched ?? "no day"}> after <${
				stored?.failures ?? 0
			}> failures and <${stored?.changes ?? 0}> changes in a row`;

			return { deltas: [] };

		} else if ( verdict === "current" ) {

			counts.unchanged++;

			// written only to complete a record kept before pages were, or to clear what the reading disproves

			const stale = stored?.size === undefined || (stored.changes ?? 0) > 0 || stored.outcome !== undefined;

			return { deltas: stale ? [record(id, page, current, { ...stored, changes: 0 })] : [] };

		} else if ( verdict === "new" && (await legacy).has(current) ) {

			counts.carried++;

			return { deltas: [record(id, page, current, { changes: 0 })] };

		} else if ( verdict === "changed" && await rekeyed(id, page, current) ) {

			counts.rekeyed++;

			// the changes counted so far were the cleaning's, not the page's

			return { deltas: [record(id, page, current, { ...stored, changes: 0 })] };

		} else {

			const changes = streak(verdict, stored);

			if ( verdict === "changed" ) { counts.changed++; }

			if ( verdict === "changed" && changes === 2 ) { await report(id, page); }

			admitted.set(id, {
				key: current, changes, failures: stored?.failures ?? 0,
				...(stored?.crawled === undefined ? {} : { crawled: stored.crawled })
			});

			return { deltas: [], page };

		}

	}

	function failed({ url, failure: { outcome, status } }: Failed, id = listed(url)): Delta {

		counts.failed++;

		return delta(id, Request, immutable({
			id,
			source,
			asked: today,
			outcome: status === undefined ? outcome : `${outcome} ${status}`
		}));

	}

	function record(id: string, page: P, key: string, { changes, failures, fetched, crawled }: Stored): Delta {

		const content = pack(page.snapshot.body);

		return delta(id, Page, immutable({

			id,
			source,

			digest: key,

			...(fetched === undefined ? {} : { fetched }),
			...(crawled === undefined ? {} : { crawled }),

			changes: changes ?? 0,
			...(failures === undefined || failures === 0 ? {} : { failures }),

			content,
			size: content.length,

			location: page.snapshot.location,
			...(page.snapshot.media === undefined ? {} : { media: page.snapshot.media })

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

/**
 * Creates a task retiring the records of the pages or entries a source no longer lists.
 *
 * Watches the whole scan go by and, once it is over, retracts the records the store holds for the source that the
 * scan never named. A scan naming fewer than half as many records as the store holds retracts nothing and logs a
 * warning. The rest of the run still goes through, so a broken index costs neither the records nor the run.
 *
 * @param source The identifier of the source the records are filed under
 * @param along The deltas retracting what a page no longer listed takes with it, given the identifier of its record;
 * defaults to none
 *
 * @returns A task converting the feed of the record identifiers scanned, or of the addresses their records are
 * {@link listed | named after}, into a feed of deltas retracting stale records, each followed by the deltas `along`
 * states for it
 */
export function delist(source: string, along: (id: string) => readonly Delta[] = () => []): Task<string, Delta> {

	return urls => {

		const existing = pipe(
			(lookup({

				virtual: true, // page records are listed by no stored directory

				entry: pages.id,
				shape: Pages,

				model: { resources: { id: {}, "?source": [source] } } // !!! DSL

			}))
			(map(page => page.id))
		);

		return pipe(
			(items(urls))
			(map(listed)) // scanned addresses name their records as the tracker does
			(retire({ survival: Survival, existing }))
			(flat(map(url => items([delta(url, Page, null), ...along(url)]))))
		);

	};

}

/**
 * Recalls what the store holds about the readings of a source.
 *
 * @param options The options governing what is recalled
 * @param options.source The identifier of the source the records are filed under
 * @param options.force Whether past readings are ignored, recalling nothing
 * @param options.known The keys recorded with what was extracted before records were kept
 *
 * @returns The records of the source keyed by identifier, the `known` keys, and the number of readings the store
 * holds, whether as records or as known keys, whichever is more; all empty under `force`
 *
 * @throws {@link !Error Error} If no execution is running and `force` is not set, as the records are looked up at once
 */
export function recall({

	source,
	force,
	known

}: {

	readonly source: string
	readonly force: boolean
	readonly known: ReadonlySet<string> | Promise<ReadonlySet<string>>

}): Readonly<{

	records: Promise<ReadonlyMap<string, Stored>>
	legacy: Promise<ReadonlySet<string>>
	held: Promise<number>

}> {

	const records: Promise<ReadonlyMap<string, Stored>> = Promise.resolve(force ? new Map() : pipe(
		(lookup({

			virtual: true, // records are listed by no stored directory

			entry: pages.id,
			shape: Pages,

			model: {
				resources: {
					id: {},
					digest: {},
					fetched: {},
					crawled: {},
					changes: {},
					failures: {},
					size: {},
					outcome: {},
					"?source": [source] // !!! DSL
				}
			}

		}))
		(toMap(record => record.id))
	));

	const legacy = Promise.resolve(force ? new Set<string>() : known);

	return {
		records,
		legacy,
		held: Promise.all([records, legacy]).then(([records, legacy]) => Math.max(records.size, legacy.size))
	};

}

/**
 * Judges a reading of a page against its record.
 *
 * @param stored What the record of the page states, if it has one
 * @param key The key of the page as read now
 * @param today The day of the run, as an ISO date
 *
 * @returns What the reading calls for
 */
export function assess(stored: Optional<Stored>, key: string, today: string): Verdict {

	if ( stored?.digest === undefined ) {

		return "new";

	} else if ( stored.fetched !== undefined && stored.fetched !== stored.crawled ) { // the last extraction failed

		return days(stored.fetched, today) < pause(stored.failures ?? 1) ? "waiting"
			: stored.digest === key ? "retry"
				: "changed";

	} else if ( stored.digest === key ) {

		return "current";

	} else {

		return stored.fetched === undefined || days(stored.fetched, today) >= delay((stored.changes ?? 0)+1) ? "changed"
			: "waiting";

	}

}

/**
 * Counts the extractions in a row finding a page changed, once a reading is admitted to extraction.
 *
 * @param verdict What the reading calls for
 * @param stored What the record of the page states, if it has one
 *
 * @returns One more than the count recorded for a changed page, the count recorded for a page tried again, and zero
 * otherwise
 */
export function streak(verdict: Verdict, stored: Optional<Stored>): number {
	return verdict === "changed" ? (stored?.changes ?? 0)+1 : verdict === "retry" ? stored?.changes ?? 0 : 0;
}

/**
 * Computes the days a page waits before it is extracted again on a change.
 *
 * @param changes The number of extractions in a row finding the page changed, the one being decided included
 *
 * @returns No days for the first two changes; then 1, 2, 4 … up to 30
 */
export function delay(changes: number): number {
	return changes <= 2 ? 0 : Math.min(2**(changes-3), Limit);
}

/**
 * Computes the days a page waits before it is extracted again after an extraction that yielded nothing.
 *
 * @param failures The number of extractions in a row that yielded nothing
 *
 * @returns 1, 2, 4 … up to 30 days, so a passing failure clears on the next run and a lasting one is tried ever
 * more rarely
 */
export function pause(failures: number): number {
	return Math.min(2**(Math.max(failures, 1)-1), Limit);
}

/**
 * Describes how two readings of a page differ.
 *
 * @param before The earlier reading
 * @param after The later reading
 *
 * @returns The lines found in one reading only, the earlier ones marked `-` and the later ones `+`, each side cut to
 * its first lines and each line to its first characters
 */
export function difference(before: string, after: string): string {

	const earlier = before.split("\n");
	const later = after.split("\n");

	return [
		...side("-", earlier, new Set(later)),
		...side("+", later, new Set(earlier))
	].join("\n");


	function side(mark: string, lines: readonly string[], others: ReadonlySet<string>): readonly string[] {

		const own = lines.filter(line => !others.has(line));

		return [
			...own.slice(0, Lines).map(line => `${mark} ${line.slice(0, Width)}`),
			...(own.length > Lines ? [`${mark} … ${own.length-Lines} more`] : [])
		];

	}

}


function days(from: string, to: string): number {
	return Math.round((Date.parse(to)-Date.parse(from))/(24*60*60*1000));
}
