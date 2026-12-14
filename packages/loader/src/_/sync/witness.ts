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
 * What a pipe read from a page, or from an entry of a source record, on one run.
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
	 * The document content is extracted from; absent for an entry of a source record.
	 */
	readonly document?: string

	/**
	 * Reads the page as the loader last kept it, with the code reading it now; absent for an entry of a source record.
	 *
	 * @returns A promise resolving to the key and the document of the kept page; `undefined` if no page was kept or
	 * the kept page yields nothing once read
	 */
	readonly kept?: () => Promise<Optional<Readonly<{ key: string, document: string }>>>

}

/**
 * An observer told about every page and entry a pipe reads, before the pipe decides what to do with it.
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
