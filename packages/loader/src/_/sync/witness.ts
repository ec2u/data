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

import type { Optional } from "@grafctory/core";


/**
 * What a pipe read from an entry of its source on one run.
 */
export type Reading = {

	/**
	 * The name of the pipe reading.
	 */
	readonly pipeline: string

	/**
	 * The identifier of the record kept for what was read.
	 */
	readonly id: string

	/**
	 * The address or name the source lists what was read under.
	 */
	readonly name: string

	/**
	 * The key computed for what was read.
	 */
	readonly key: string

	/**
	 * The key the record states; absent if nothing was recorded yet.
	 */
	readonly recorded?: string

	/**
	 * The text the entry was read into; absent where the pipe keeps none.
	 */
	readonly document?: string

	/**
	 * Reads the entry as the loader last kept it, with the code reading it now; absent where no copy is kept.
	 *
	 * @returns A promise resolving to the key and the document of the kept copy; `undefined` if no copy was kept or
	 * the kept copy yields nothing once read
	 */
	readonly kept?: () => Promise<Optional<Readonly<{ key: string, document: string }>>>

}

/**
 * An observer told about every entry a pipe reads, before the pipe decides what to do with it.
 */
export type Witness = (reading: Reading) => void;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates the observer of what pipes read.
 *
 * Observes nothing by default: an execution binds a witness of its own to see what its pipes read without changing
 * what they do, as the probe of a pipe does.
 *
 * @returns A witness ignoring what it is told
 */
export function createWitness(): Witness {
	return () => {};
}
