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

import { base } from "@ec2u/data-shared";
import { integer } from "@grafctory/blue/number";
import { reference } from "@grafctory/blue/reference";
import { id, multiple, optional, required, resource } from "@grafctory/blue/resource";
import { date, iri, string } from "@grafctory/blue/string";
import { createNamespace, resolve } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";
import { delta, type Delta, lookup, retire } from "@grafctory/data-store";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toMap } from "@grafctory/flow/sinks";
import { flat, map } from "@grafctory/flow/tasks";
import { pack, type Snapshot } from "./snapshot.js";


/**
 * The smallest fraction of the records of a source a single run must leave in place.
 */
const Survival = 0.5;

/**
 * The terms records are stated with.
 *
 * Declared here rather than among the shared vocabularies, as nothing a record states is published.
 */
const terms = createNamespace(resolve(base, "terms#"), [
	"Page",
	"Spending",
	"source",
	"digest",
	"fetched",
	"crawled",
	"changes",
	"failures",
	"content",
	"size",
	"location",
	"media",
	"asked",
	"outcome",
	"day",
	"spent"
]);


/**
 * The directory of the page records.
 *
 * Names the records as a whole, so that they can be retrieved together. The directory itself is never stored: the
 * records are private bookkeeping of the loader, not a dataset of the hub, and nothing they hold is published.
 */
export const pages = immutable({

	id: resolve(base, "/pages/")

});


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
 * Retrieves the day records are dated with.
 *
 * @returns The current day, as an ISO date
 */
export function day(): string {
	return new Date().toISOString().slice(0, 10);
}

/**
 * Names the source the pages read by a pipe are filed under.
 *
 * Meant for pipes with no resource of their own to file their pages under, as event pipes file theirs under their
 * publisher. The name is derived from the pipe alone, so every run of it finds the records kept by earlier runs.
 *
 * @param pipeline The name of the pipe reading the pages, as a root-relative path
 *
 * @returns The identifier of the source of the pages of `pipeline`
 */
export function filed(pipeline: string): string {
	return resolve(pages.id, pipeline.replace(/^\/+/, ""));
}

/**
 * Names the record of a page after its address.
 *
 * The store takes no query and no fragment in the name of an entry, so those of the address are escaped. An address
 * with neither names its record as it stands, and a name is left as it is when named again.
 *
 * @param url The address of the page
 *
 * @returns The identifier of the record of the page at `url`
 */
export function listed(url: string): string {
	return url.replace(/[?#]/g, mark => encodeURIComponent(mark));
}

/**
 * Names the record of what a source had extracted on a day.
 *
 * @param source The source the record is kept for
 *
 * @returns The identifier of the spending record of `source`
 */
export function charged(source: string): string {
	return resolve(base, `/allowances/${encodeURIComponent(source)}`);
}

/**
 * Recovers the address of a page from the name of its record.
 *
 * @param id The identifier of a record {@link listed | named after the address} of its page
 *
 * @returns The address of the page; an address that itself spells out an escaped `?` or `#` comes back with it
 * unescaped
 */
export function address(id: string): string {
	return id.replace(/%3F/g, "?").replace(/%23/g, "#");
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The shape of the {@link pages | page record directory}, holding every record whatever source listed its page.
 *
 * No link from the directory to its records is stored, so the records can only be read through a virtual lookup.
 */
export function Pages() {
	return resource({

		name: "Page Records",
		description: "The records the loader keeps of the source pages it read."

	}, {

		id: id(),

		resources: multiple(reference(Page))

	});
}

/**
 * The record of a source page read by the loader, kept so that a page is read again only when it has to be.
 *
 * A record belongs to no dataset and is no resource of the hub. It holds what the loader needs to tell a page that
 * changed from one that did not, a page edited from one that never reads the same twice, and a page that is gone from
 * one that failed to answer, along with the page as it was last received. Nothing in it is meant for publication.
 */
export function Page() {
	return resource({

		space: terms,
		class: terms.Page,

		name: "Page Record",
		description: "The record the loader keeps of a source page it read."

	}, {

		id: id(),

		source: required(iri, {

			name: "Page Source",
			description: "The source listing the page among its contents."

		}),

		digest: optional(string, {

			name: "Page Digest",
			description: "A fingerprint of what was read from the page when content was last extracted from it."

		}),

		fetched: optional(date, {

			name: "Page Fetched",
			description: "The day content was last extracted from the page, whether the extraction succeeded or not."

		}),

		crawled: optional(date, {

			name: "Page Crawled",
			description: "The day content was last extracted from the page successfully."

		}),

		changes: optional(integer({ minInclusive: 0 }), {

			name: "Page Changes",
			description: "The number of extractions in a row that found the page changed since the one before."

		}),

		failures: optional(integer({ minInclusive: 0 }), {

			name: "Page Failures",
			description: "The number of extractions in a row that yielded nothing; absent if the last one succeeded."

		}),

		content: optional(string, {

			name: "Page Content",
			description: "The page as it was received when content was last extracted from it, compressed and encoded."

		}),

		size: optional(integer({ minInclusive: 0 }), {

			name: "Page Size",
			description: "The length of the kept page content, as stored."

		}),

		location: optional(string, {

			name: "Page Location",
			description: "The address the kept page content was served from, which its references are resolved against."

		}),

		media: optional(string, {

			name: "Page Media Type",
			description: "The media type the kept page content was served with."

		}),

		asked: optional(date, {

			name: "Page Asked",
			description: "The day the source last failed to serve the page."

		}),

		outcome: optional(string, {

			name: "Page Outcome",
			description: "What the last failed request said about the page; absent once the page is served again."

		})

	});
}

/**
 * The part of a {@link Page | page record} stating a request the source failed to serve.
 *
 * Stated on its own, so that recording a failed request replaces neither the fingerprint nor the content kept from the
 * last time the page was served: a failure is never a change to the page.
 */
export function Request() {
	return resource({

		space: terms,
		class: terms.Page,

		name: "Page Request",
		description: "The record the loader keeps of a request for a source page that failed."

	}, {

		id: id(),

		source: required(iri, {

			name: "Page Source",
			description: "The source listing the page among its contents."

		}),

		asked: required(date, {

			name: "Page Asked",
			description: "The day the source last failed to serve the page."

		}),

		outcome: required(string, {

			name: "Page Outcome",
			description: "What the last failed request said about the page."

		})

	});
}

/**
 * The record of what a source had extracted on a day.
 *
 * Private bookkeeping of the loader, like the page records: it belongs to no dataset and is no resource of the hub.
 */
export function Spending() {
	return resource({

		space: terms,
		class: terms.Spending,

		name: "Extraction Spending",
		description: "The record the loader keeps of the entries it extracted from a source on a day."

	}, {

		id: id(),

		day: required(date, {

			name: "Spending Day",
			description: "The day the entries were extracted."

		}),

		spent: required(integer({ minInclusive: 0 }), {

			name: "Spending Count",
			description: "The number of entries extracted on the day."

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * States the record of a page, or of an entry read from a source record.
 *
 * @param id The identifier of the record
 * @param source The identifier of the source the record is filed under
 * @param key The key of the page or entry as read
 * @param stored What the record states about the readings so far, with no count of changes standing for zero and a
 * zero count of failures for none
 * @param snapshot The page as received, kept packed on its record; absent for an entry of a source record
 *
 * @returns The change stating the record
 */
export function record(
	id: string,
	source: string,
	key: string,
	{ changes, failures, fetched, crawled }: Stored,
	snapshot?: Snapshot
): Delta {
	return delta(id, Page, immutable({

		id,
		source,

		digest: key,

		...(fetched === undefined ? {} : { fetched }),
		...(crawled === undefined ? {} : { crawled }),

		changes: changes ?? 0,
		...(failures === undefined || failures === 0 ? {} : { failures }),

		...(snapshot === undefined ? {} : kept(snapshot))

	}));
}

/**
 * Recalls what the store holds about the readings of a source.
 *
 * @param options The options governing what is recalled
 * @param options.source The identifier of the source the records are filed under
 * @param options.force Whether past readings are ignored, recalling nothing; defaults to `false`
 * @param options.known The keys recorded with what was extracted before records were kept; defaults to none
 *
 * @returns The records of the source keyed by identifier, the `known` keys, and the number of readings the store
 * holds, whether as records or as known keys, whichever is more; all empty under `force`
 *
 * @throws {@link !Error Error} If no execution is running and `force` is not set, as the records are looked up at once
 */
export function recall({

	source,
	force = false,
	known = new Set<string>()

}: {

	readonly source: string
	readonly force?: boolean
	readonly known?: ReadonlySet<string> | Promise<ReadonlySet<string>>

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
 * Packs what a record keeps of a page as received.
 */
function kept({ location, media, body }: Snapshot) {

	const content = pack(body);

	return {

		content,
		size: content.length,

		location,
		...(media === undefined ? {} : { media })

	};

}
