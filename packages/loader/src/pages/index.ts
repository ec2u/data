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

import { base, ec2u } from "@ec2u/data-shared";
import { reference } from "@grafctory/blue/reference";
import { id, multiple, optional, required, resource } from "@grafctory/blue/resource";
import { date, iri, string } from "@grafctory/blue/string";
import { resolve } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";


/**
 * The directory of the page records.
 *
 * Names the records as a whole, so that they can be retrieved together. The directory itself is never stored: the
 * records are private bookkeeping of the loader, not a dataset of the hub, and nothing they hold is published.
 */
export const pages = immutable({

	id: resolve(base, "/pages/")

});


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
 * The record of a source page read by the loader, kept so that a page already read is not read again.
 *
 * A record belongs to no dataset and is no resource of the hub. It holds only what the loader needs to decide whether
 * a page is to be read again, and nothing meant for publication.
 */
export function Page() {
	return resource({

		space: ec2u,
		class: ec2u.Page,

		name: "Page Record",
		description: "The record the loader keeps of a source page it read."

	}, {

		id: id(),

		source: required(iri, {

			name: "Page Source",
			description: "The publisher listing the page among its contents."

		}),

		digest: required(string, {

			name: "Page Digest",
			description: "A fingerprint of the content the page carried when it was last read."

		}),

		fetched: optional(date, {

			name: "Page Fetched",
			description: "The day content was last extracted from the page, whether the extraction succeeded or not."

		}),

		crawled: optional(date, {

			name: "Page Crawled",
			description: "The day content was last extracted from the page successfully."

		})

	});
}
