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
import { delta, type Delta, lookup } from "@grafctory/data-store";
import type { Feed } from "@grafctory/flow";
import { directory, type Stored } from "../sync/index.core.js";
import { stated } from "../sync/records.js";
import { type Kept, Page, Pages } from "./index.core.js";
import { pack, type Snapshot } from "./snapshot.js";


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
