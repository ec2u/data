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
import { type Feed, pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toMap } from "@grafctory/flow/sinks";
import { flat, map } from "@grafctory/flow/tasks";
import { digest } from "@grafctory/mime-json";


/**
 * The smallest fraction of the records of a source a single run must leave in place.
 */
const Survival = 0.5;

/**
 * The terms records are stated with.
 *
 * Declared here rather than among the shared vocabularies, as nothing a record states is published. The names are
 * those of the first records kept, which were all of web pages: records already stored must keep reading.
 */
const terms = createNamespace(resolve(base, "terms#"), [
	"Page",
	"source",
	"digest",
	"fetched",
	"crawled",
	"changes",
	"failures"
]);


/**
 * The directory of the records.
 *
 * Names the records as a whole, so that they can be retrieved together. The directory itself is never stored: the
 * records are private bookkeeping of the loader, not a dataset of the hub, and nothing they hold is published.
 */
export const directory = immutable({

	id: resolve(base, "/pages/") // named after the first records kept, like the terms

});


/**
 * What the record of an entry states about its past readings.
 */
export type Stored = {

	readonly digest?: string
	readonly tried?: string
	readonly succeeded?: string
	readonly changes?: number
	readonly failures?: number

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
 * Names the source the entries read by a pipe are filed under.
 *
 * Meant for pipes with no resource of their own to file their entries under. The name is derived from the pipe
 * alone, so every run of it finds the records kept by earlier runs.
 *
 * @param pipeline The name of the pipe reading the entries, as a root-relative path
 *
 * @returns The identifier of the source of the entries of `pipeline`
 */
export function filed(pipeline: string): string {
	return resolve(directory.id, pipeline.replace(/^\/+/, ""));
}

/**
 * Names the record of an entry after the name its source lists it under.
 *
 * @param source The identifier of the source the record is filed under
 * @param name The name the source lists the entry under
 *
 * @returns The identifier of the record of the entry `source` lists as `name`
 */
export function entered(source: string, name: string): string {
	return `${source}/${digest(name)}`;
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The shape of the {@link directory | record directory}, holding every record whatever source listed its entry.
 *
 * No link from the directory to its records is stored, so the records can only be read through a virtual lookup.
 */
export function Memories() {
	return resource({

		name: "Records",
		description: "The records the loader keeps of the source entries it read."

	}, {

		id: id(),

		resources: multiple(reference(Memory))

	});
}

/**
 * The record of a source entry read by the loader, kept so that an entry is completed again only when it has to be.
 *
 * A record belongs to no dataset and is no resource of the hub. It holds what the loader needs to tell an entry that
 * changed from one that did not, and an entry edited from one that never reads the same twice. Nothing in it is
 * meant for publication.
 */
export function Memory() {
	return resource({

		space: terms,
		class: terms.Page,

		name: "Record",
		description: "The record the loader keeps of a source entry it read."

	}, members());
}

/**
 * States the properties every record carries, for the shapes of records that keep more about their entries.
 *
 * @returns The properties of a {@link Memory | record}, each bound to the term it is stored under
 */
export function members() {
	return {

		id: id(),

		source: required(iri, {

			forward: terms.source,

			name: "Record Source",
			description: "The source listing the entry among its contents."

		}),

		digest: optional(string, {

			forward: terms.digest,

			name: "Record Key",
			description: "A fingerprint of what was read from the entry when it was last completed."

		}),

		tried: optional(date, {

			forward: terms.fetched,

			name: "Record Tried",
			description: "The day the entry was last completed, whether the completion succeeded or not."

		}),

		succeeded: optional(date, {

			forward: terms.crawled,

			name: "Record Succeeded",
			description: "The day the entry was last completed successfully."

		}),

		changes: optional(integer({ minInclusive: 0 }), {

			forward: terms.changes,

			name: "Record Changes",
			description: "The number of completions in a row that found the entry changed since the one before."

		}),

		failures: optional(integer({ minInclusive: 0 }), {

			forward: terms.failures,

			name: "Record Failures",
			description: "The number of completions in a row that yielded nothing; absent if the last one succeeded."

		})

	};
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * States what the record of an entry holds.
 *
 * @param id The identifier of the record
 * @param source The identifier of the source the record is filed under
 * @param key The key of the entry as read
 * @param stored What the record states about the readings so far, with no count of changes standing for zero and a
 * zero count of failures for none
 *
 * @returns The state of the record
 */
export function stated(id: string, source: string, key: string, { changes, failures, tried, succeeded }: Stored) {
	return {

		id,
		source,

		digest: key,

		...(tried === undefined ? {} : { tried }),
		...(succeeded === undefined ? {} : { succeeded }),

		changes: changes ?? 0,
		...(failures === undefined || failures === 0 ? {} : { failures })

	};
}

/**
 * States the record of an entry.
 *
 * @param id The identifier of the record
 * @param source The identifier of the source the record is filed under
 * @param key The key of the entry as read
 * @param stored What the record states about the readings so far
 *
 * @returns The change stating the record
 */
export function record(id: string, source: string, key: string, stored: Stored): Delta {
	return delta(id, Memory, immutable(stated(id, source, key, stored)));
}

/**
 * Lists the records the store holds for a source.
 *
 * @param source The identifier of the source the records are filed under
 *
 * @returns A feed of what each record states, along with its identifier
 */
export function listing(source: string): Feed<Stored & { readonly id: string }> {
	return lookup({

		virtual: true, // records are listed by no stored directory

		entry: directory.id,
		shape: Memories,

		model: {
			resources: {
				id: {},
				digest: {},
				tried: {},
				succeeded: {},
				changes: {},
				failures: {},
				"?source": [source] // !!! DSL
			}
		}

	});
}

/**
 * Recalls what the store holds about the readings of a source.
 *
 * @typeParam S The type of what a record states
 *
 * @param options The options governing what is recalled
 * @param options.source The identifier of the source the records are filed under
 * @param options.force Whether past readings are ignored, recalling nothing; defaults to `false`
 * @param options.known The keys recorded with what was completed before records were kept; defaults to none
 * @param options.list The function listing the records of a source; {@link listing} for records keeping nothing
 * more about their entries
 *
 * @returns The records of the source keyed by identifier, the `known` keys, and the number of readings the store
 * holds, whether as records or as known keys, whichever is more; all empty under `force`
 *
 * @throws {@link !Error Error} If no execution is running and `force` is not set, as the records are looked up at once
 */
export function recall<S extends Stored>({

	source,
	force = false,
	known = new Set<string>(),

	list

}: {

	readonly source: string
	readonly force?: boolean
	readonly known?: ReadonlySet<string> | Promise<ReadonlySet<string>>

	readonly list: (source: string) => Feed<S & { readonly id: string }>

}): Readonly<{

	records: Promise<ReadonlyMap<string, S>>
	legacy: Promise<ReadonlySet<string>>
	held: Promise<number>

}> {

	const records: Promise<ReadonlyMap<string, S>> = Promise.resolve(force ? new Map() : pipe(
		(list(source))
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
 * Creates a task retiring the records of the entries a source no longer lists.
 *
 * Watches the whole scan go by and, once it is over, retracts the records the store holds for the source that the
 * scan never named. A scan naming fewer than half as many records as the store holds retracts nothing and logs a
 * warning. The rest of the run still goes through, so a broken index costs neither the records nor the run.
 *
 * @param source The identifier of the source the records are filed under
 * @param retract The deltas retracting a stale record and what its entry takes with it, given the identifier of the
 * record; defaults to retracting the record alone
 *
 * @returns A task converting the feed of the record identifiers scanned into a feed of the deltas `retract` states
 * for each stale record
 */
export function delist(
	source: string,
	retract: (id: string) => readonly Delta[] = id => [delta(id, Memory, null)]
): Task<string, Delta> {

	return ids => {

		const existing = pipe(
			(lookup({

				virtual: true, // records are listed by no stored directory

				entry: directory.id,
				shape: Memories,

				model: { resources: { id: {}, "?source": [source] } } // !!! DSL

			}))
			(map(record => record.id))
		);

		return pipe(
			(items(ids))
			(retire({ survival: Survival, existing }))
			(flat(map(id => items(retract(id)))))
		);

	};

}
