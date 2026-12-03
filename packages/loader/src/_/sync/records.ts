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
import { delta, type Delta, lookup, retire } from "@grafctory/data-store";
import { type Feed, pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toMap } from "@grafctory/flow/sinks";
import { flat, map } from "@grafctory/flow/tasks";
import { directory, Memories, Memory, type Stored } from "./index.core.js";


/**
 * The smallest fraction of the records of a source a single run must leave in place.
 */
const Survival = 0.5;


/**
 * Retrieves the day records are dated with.
 *
 * @returns The current day, as an ISO date
 */
export function day(): string {
	return new Date().toISOString().slice(0, 10);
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
