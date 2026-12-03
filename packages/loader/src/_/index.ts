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


/**
 * The terms page records are stated with.
 *
 * Declared here rather than among the shared vocabularies, as nothing a record states is published.
 */
const terms = createNamespace(resolve(base, "terms#"), [
	"Page",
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
	"outcome"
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
