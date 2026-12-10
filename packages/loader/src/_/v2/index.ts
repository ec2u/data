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

/**
 * The items an incremental run carries from one stage to the next.
 *
 * A sketch of the design in `index.md` and `index.puml`, with no stage implemented yet. A pipe lists the addresses of
 * the items of its source, and a {@link Plugin} receives, reads and extracts them. Every feed carries one type: the
 * scan yields {@link Scanned} items, and the branch from the lookup to the commit carries an {@link Item} for each key
 * the scan lists. The branch from cross to the commit carries an {@link Unlisted} item for each key stored and never
 * listed.
 *
 * @module
 */

import type { Lazy, Optional } from "@grafctory/core";
import type { Delta, Tally } from "@grafctory/data-store";


/**
 * What a kind of source supplies to the framework: fetching items, reading what the source served, and stating
 * resources from it.
 *
 * No function decides anything: every verdict is the framework's.
 *
 * @typeParam A The type of the address a pipe lists an item under
 * @typeParam R The type of an item as received from the source
 * @typeParam C The type of the content of an item
 */
export type Plugin<A, R, C> = {

	/**
	 * Fetches an item from its source.
	 *
	 * Shared by every pipe reading sources of one kind, so that how many requests run at once and how a failed request
	 * is told apart are settled once for that kind.
	 *
	 * @param address The address the pipe listed the item under
	 *
	 * @returns A promise resolving to the item as received, or to the failure of its request, which {@link read} reads
	 * as an unavailable item
	 */
	receive(address: A): Promise<R>

	/**
	 * Reads an item as received, whether received now or kept from an earlier run.
	 *
	 * Reading a kept copy as an item received now is what tells a change of the code from a change of the source.
	 *
	 * @param received The item as received
	 *
	 * @returns A promise resolving to the item as read, or to nothing if the source says it is gone, so that it reads
	 * as a removal
	 */
	read(received: R): Promise<Optional<Scanned<R, C>>>

	/**
	 * States the resources of an item, calling the model as it sees fit.
	 *
	 * @param content The content of the item
	 *
	 * @returns A promise resolving to the changes stating the resources of the item; none if it yields nothing
	 */
	extract(content: C): Promise<readonly Delta[]>

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * An item the scan of a source lists, whether the source made it available or not.
 *
 * The status keeps an item the source failed to deliver from being taken as content or as a removal.
 *
 * @typeParam R The type of an item as received from the source
 * @typeParam C The type of the content of an item
 */
export type Scanned<R, C> =
	| Available<R, C>
	| Unavailable

/**
 * A scanned item the source made available.
 *
 * @typeParam R The type of the item as received from the source
 * @typeParam C The type of the content of the item
 */
export type Available<R, C> = {

	readonly status: "available"

	/**
	 * The identifier of the item within its source, stable across runs.
	 */
	readonly key: string

	/**
	 * The digest of the content as read now, compared with the stored one to find the items that changed.
	 */
	readonly digest: string

	/**
	 * The content of the item, loaded at most once, and only if no stage decided the item before its extraction.
	 *
	 * A source stating a digest without serving the content is thus read no further for items decided earlier.
	 */
	readonly content: Lazy<Promise<C>>

	/**
	 * The item as received, kept with its record once it is extracted, so that a later run can read it again.
	 */
	readonly received: R

}

/**
 * A scanned item the source failed to make available.
 *
 * What is stored under the key stays as it is, nothing is written, and the item is scanned again on the next run.
 */
export type Unavailable = {

	readonly status: "unavailable"

	/**
	 * The identifier of the item within its source, stable across runs.
	 */
	readonly key: string

	/**
	 * Why the source failed to make the item available, as the warning states it.
	 */
	readonly reason: string

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * What the store holds for a source under a key, as earlier runs left it.
 */
export type Stored = {

	/**
	 * The identifier of the item within its source, stable across runs.
	 */
	readonly key: string

	/**
	 * The digest of the content at the last attempt to extract the item.
	 */
	readonly digest?: string

	/**
	 * The date of the last attempt to extract the item, which the days it waits when unstable or failing run from.
	 */
	readonly tried?: string

	/**
	 * How many times in a row the content changed; from the third, the item waits 1, 2, 4 … up to 30 days.
	 */
	readonly changes?: number

	/**
	 * How many attempts in a row stated nothing; the item waits 1, 2, 4 … up to 30 days, doubling with each.
	 */
	readonly failures?: number

	/**
	 * The identifiers of the resources the item stated at its last successful extraction.
	 *
	 * Retracted when the item is gone, and those no longer stated retracted when it is extracted again.
	 */
	readonly stated?: readonly string[]

}


/**
 * An item the scan listed, on its way through the stages, with all that is known about it so far.
 *
 * The one type every feed carries from the lookup to the commit. A stage decides an item by giving it a verdict, and
 * every later stage passes a decided item on untouched.
 *
 * @typeParam R The type of the item as received from the source
 * @typeParam C The type of the content of the item
 */
export type Item<R, C> = {

	/**
	 * The identifier of the item within its source, stable across runs.
	 */
	readonly key: string

	/**
	 * The item as the scan yielded it.
	 */
	readonly scanned: Scanned<R, C>

	/**
	 * What the store holds under the key; absent if it holds nothing.
	 */
	readonly stored?: Stored

	/**
	 * What became of the item; absent until a stage decides it.
	 */
	readonly verdict?: Verdict

	/**
	 * The changes to write for the item, in order; none until a stage adds what its verdict calls for.
	 *
	 * An extracted item carries the resources stated for it and the retraction of those it no longer states, then the
	 * update of what is stored for it, with the copy of what was received, so that a run cut short never leaves it
	 * stored as extracted without its resources.
	 */
	readonly changes: readonly Delta[]

}

/**
 * What a stage decided about an item.
 */
export type Verdict =
	| "held" // hold: skipped, as the source did not make it available
	| "matched" // match: skipped, as available under the digest it is stored with and last extracted with resources
	| "rekeyed" // rekey: skipped with its stored digest updated, as only the code reading it changed
	| "paced" // pace: postponed, as changing too often to be extracted yet
	| "deferred" // defer: postponed, as failing too often to be extracted yet
	| "capped" // cap: held back for a later day, as past the cap of the day for its source
	| "extracted" // extract: extracted, with resources stated for it
	| "dropped" // extract: extracted, with nothing stated for it


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * An item the store holds for a source and a scan drawn to its end never listed.
 *
 * Cross yields one for each such key, on a branch of its own. Spare keeps them all if the scan looks broken, and
 * retire retracts the rest.
 */
export type Unlisted = {

	/**
	 * The identifier of the item within its source, stable across runs.
	 */
	readonly key: string

	/**
	 * What the store holds under the key.
	 */
	readonly stored: Stored

	/**
	 * What became of the item; absent until a stage decides it.
	 */
	readonly verdict?: Retirement

	/**
	 * The changes to write for the item, in order; none unless it was retired.
	 *
	 * A retired item carries the retraction of the resources its record says it stated, then that of what is stored
	 * for it, so that a run cut short never leaves a stored item without the resources it names.
	 */
	readonly changes: readonly Delta[]

}

/**
 * What became of an item the scan never listed.
 */
export type Retirement =
	| "spared" // spare: kept, as never listed by a scan that looks broken
	| "retired" // retire: retracted, as never listed by a scan that ran to its end


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The account of a run: how many items it gave each verdict.
 *
 * Counts items, where the {@link Tally} of the writes counts changes: an item with several changes counts once here,
 * and one decided with no change to write counts all the same. A run capping any item fails once its changes are
 * written.
 */
export type Census = Readonly<Record<Verdict | Retirement, number>>
