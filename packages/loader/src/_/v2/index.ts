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
 * A sketch of the design in `index.md` and `index.puml`, with no stage implemented yet. Every feed carries one type,
 * and the type changes only where a stage changes what is known about every item going by.
 *
 * | Feed               | Type               | Carries                                                     |
 * |--------------------|--------------------|-------------------------------------------------------------|
 * | scan → lookup      | {@link Scanned}    | what the source lists, available or not                     |
 * | lookup → hold      | {@link Found}      | the same, each paired with what is stored under its key     |
 * | hold → … → complete | {@link Item}      | available items still open, among those already decided     |
 * | complete → record  | {@link Attempted}  | open items with what the model stated, among those decided  |
 * | record → … → commit | {@link Decided}   | decided items only                                          |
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
	 * The content of the item, loaded at most once, and only if no stage decided the item before its completion.
	 *
	 * A source stating a digest without serving the content is thus read no further for current items.
	 */
	readonly content: Lazy<Promise<C>>

}

/**
 * A scanned item the source failed to make available.
 *
 * The store keeps whatever it holds under the key, and the item is tried again on the next run.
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

	readonly key: string

	readonly digest?: string

	readonly tried?: string
	readonly succeeded?: string

	readonly changes?: number
	readonly failures?: number

}


/**
 * A scanned item paired with what the store holds under its key, if anything.
 *
 * @typeParam C The type of the content read from the item
 */
export type Found<C> = {

	readonly scanned: Scanned<C>
	readonly stored?: Stored

}

/**
 * An item on its way through the stages deciding what becomes of it.
 *
 * @typeParam C The type of the content read from the item
 */
export type Item<C> = Open<C> | Decided

/**
 * An available item that no stage decided yet: it reaches the model unless a later stage decides it.
 *
 * @typeParam C The type of the content of the item
 */
export type Open<C> = {

	readonly scanned: Available<C>
	readonly stored?: Stored

}

/**
 * An item on its way out of completion: an open one now carries what the model stated for it, possibly nothing.
 *
 * @typeParam C The type of the content read from the item
 */
export type Attempted<C> = Open<C> & { readonly stated: readonly Delta[] } | Decided

/**
 * An item a stage decided, which every later stage passes on untouched.
 */
export type Decided = {

	readonly key: string
	readonly verdict: Verdict

	/**
	 * The changes the verdict calls for, in the order they are to be written.
	 */
	readonly changes: readonly Delta[]

}

/**
 * What a stage decided about an item.
 */
export type Verdict =
	| "unavailable" // hold: not made available by the source
	| "current" // match: available under the digest it is stored with
	| "rekeyed" // rekey: changed by the code reading it alone
	| "waiting" // pace, retry: changing or failing too often to be completed yet
	| "refused" // admit: past what the source may complete today
	| "completed" // record: stated by the model
	| "dropped" // record: yielding nothing on completion
	| "retired" // trust: no longer named by a scan that can be trusted
	| "spared" // trust: no longer named by a scan that looks broken
