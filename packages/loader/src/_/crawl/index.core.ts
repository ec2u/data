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
 * The records kept of source pages.
 *
 * A page record is a {@link Memory | record} that also keeps the page as it was last received and what the last
 * failed request for it said. Records already stored are read as they were written: class, terms and names are frozen.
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
import { delta, type Delta, lookup } from "@grafctory/data-store";
import type { Feed } from "@grafctory/flow";
import { directory, Memory, stated, type Stored } from "../sync/records.js";
import { pack, type Snapshot } from "./snapshot.js";


/**
 * The terms page records are stated with, beyond those every record carries.
 */
const terms = createNamespace(resolve(base, "terms#"), [
	"Page",
	"source",
	"content",
	"size",
	"location",
	"media",
	"asked",
	"outcome"
]);


/**
 * What the record of a page states about its past readings.
 */
export type Kept = Stored & {

	readonly size?: number
	readonly outcome?: string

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
 * The shape of the {@link directory | record directory}, read as holding page records.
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
 * Beyond what every record holds, it tells a page that is gone from one that failed to answer, and keeps the page
 * as it was last received. Nothing in it is meant for publication.
 */
export function Page() {
	return resource(Memory, {

		space: terms,
		class: terms.Page,

		name: "Page Record",
		description: "The record the loader keeps of a source page it read."

	}, {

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
export function Unserved() {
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


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * States the record of a page.
 *
 * @param id The identifier of the record
 * @param source The identifier of the source the record is filed under
 * @param key The key of the page as read
 * @param stored What the record states about the readings so far
 * @param snapshot The page as received, kept packed on its record
 *
 * @returns The change stating the record
 */
export function record(id: string, source: string, key: string, stored: Stored, { location, media, body }: Snapshot): Delta {

	const content = pack(body);

	return delta(id, Page, immutable({

		...stated(id, source, key, stored),

		content,
		size: content.length,

		location,
		...(media === undefined ? {} : { media })

	}));

}

/**
 * Lists the page records the store holds for a source.
 *
 * @param source The identifier of the source the records are filed under
 *
 * @returns A feed of what each record states, along with its identifier
 */
export function listing(source: string): Feed<Kept & { readonly id: string }> {
	return lookup({

		virtual: true, // records are listed by no stored directory

		entry: directory.id,
		shape: Pages,

		model: {
			resources: {
				id: {},
				digest: {},
				tried: {},
				succeeded: {},
				changes: {},
				failures: {},
				size: {},
				outcome: {},
				"?source": [source] // !!! DSL
			}
		}

	});
}
