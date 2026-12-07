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
 * A sketch of the design in `index.md` and `index.puml`, with no stage implemented yet. Every feed carries one type:
 * the scan yields {@link Scanned} items, and every feed from the lookup to the commit carries an {@link Item}.
 *
 * @module
 */

import type { Lazy } from "@grafctory/core";
import type { Delta } from "@grafctory/data-store";


/**
 * An item the scan of a source lists, whether the source made it available or not.
 *
 * The status keeps an item the source failed to deliver from being taken as content or as a removal.
 *
 * @typeParam C The type of the content of an item
 */
export type Scanned<C> =
	| Available<C>
	| Unavailable

/**
 * A scanned item the source made available.
 *
 * @typeParam C The type of the content of the item
 */
export type Available<C> = {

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
	 * The content of the item, loaded at most once by the plug-in of its kind of source, and only if no stage decided
	 * the item before its completion.
	 *
	 * A source stating a digest without serving the content is thus read no further for items decided earlier.
	 */
	readonly content: Lazy<Promise<C>>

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
	 * The digest of the content at the last attempt to complete the item.
	 */
	readonly digest?: string

	/**
	 * The date of the last attempt to complete the item, which the days it waits when unstable or failing run from.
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

}


/**
 * An item on its way through the stages, with all that is known about it so far.
 *
 * The one type every feed carries from the lookup to the commit. A stage decides an item by giving it a verdict, and
 * every later stage passes a decided item on untouched.
 *
 * @typeParam C The type of the content of the item
 */
export type Item<C> = {

	/**
	 * The identifier of the item within its source, stable across runs.
	 */
	readonly key: string

	/**
	 * The item as the scan yielded it; absent if the scan never yielded the key.
	 */
	readonly scanned?: Scanned<C>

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
	 * A completed item carries the resources stated for it and the copy of its content to keep, then the update of
	 * what is stored for it, so that a run cut short never leaves it stored as completed without its resources.
	 */
	readonly changes: readonly Delta[]

}

/**
 * What a stage decided about an item.
 */
export type Verdict =
	| "unavailable" // hold: skipped, as the source did not make it available
	| "current" // match: skipped, as available under the digest it is stored with and last completed with resources
	| "rekeyed" // rekey: skipped with its stored digest updated, as only the code reading it changed
	| "waiting" // pace, retry: postponed, as changing or failing too often to be completed yet
	| "refused" // admit: refused, as past the cap of the day for its source
	| "completed" // record: completed, with resources stated for it
	| "dropped" // record: completed, with nothing stated for it
	| "retired" // trust: retracted, as never listed by a scan that ran to its end
	| "spared" // trust: kept, as never listed by a scan that looks broken
