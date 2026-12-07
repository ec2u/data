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
 * The records the loader keeps of what its pipes read and spend.
 *
 * Records are private bookkeeping: they belong to no dataset, and nothing they hold is ever published. Records already
 * stored are read as they were written, so the terms they are stated with are frozen.
 *
 * @module
 */

import { base } from "@ec2u/data-shared";
import { integer } from "@grafctory/blue/number";
import { reference } from "@grafctory/blue/reference";
import { id, multiple, optional, required, resource } from "@grafctory/blue/resource";
import { date, iri, string } from "@grafctory/blue/string";
import { createNamespace, resolve } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";
import { digest } from "@grafctory/mime-json";


/**
 * The terms records are stated with.
 *
 * Declared here rather than among the shared vocabularies, as nothing a record states is published.
 */
export const terms = createNamespace(resolve(base, "terms#"), [

	"source",
	"digest",
	"changes",
	"failures",

	"Spending",
	"day",
	"spent",

	// !!! transient: the names of the first records kept, which were all of web pages; they belong to the vocabulary
	// !!! of crawl and stand in here only until the stored records are upgraded, as ../_.md states, each to the
	// !!! neutral name that follows it

	"Page", // >> Record, leaving Page to crawl as the class of the records of pages alone
	"fetched", // >> tried
	"crawled" // >> succeeded

]);


/**
 * The directory of the records.
 *
 * Names the records as a whole, so that they can be retrieved together. The directory itself is never stored: the
 * records are private bookkeeping of the loader, not a dataset of the hub, and nothing they hold is published.
 */
export const directory = immutable({

	id: resolve(base, "/pages/") // !!! transient, like the terms named after pages: >> /records/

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

	}, {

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

	});
}

/**
 * The record of what a source had extracted on a day.
 *
 * Private bookkeeping of the loader, like the records of its entries: it belongs to no dataset and is no resource of the hub.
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
