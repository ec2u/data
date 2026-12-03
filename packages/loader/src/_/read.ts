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
import type { Markdown } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import { fetch } from "@grafctory/data-url";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { find } from "@grafctory/flow/sinks";
import { map, trim, when } from "@grafctory/flow/tasks";
import { denoise, focus, html, untag } from "@grafctory/mime-xml";
import { type Failure, failure } from "./failure.js";
import { Embedded } from "./render.js";
import { replay, type Snapshot, snapshot } from "./snapshot.js";
import { unbust, unfeed } from "./umea.js";


/**
 * A way of reading a served page into the document content is extracted from.
 *
 * Given the address the page was served from, creates the task reading its response. The same cleaner reads a page as
 * it arrives and as it was kept, so that the two readings differ only if the page or the cleaner itself did.
 */
export type Cleaner = (location: string) => Task<Response, Markdown>;

/**
 * A source page read into a document, along with the address the scan listed it under and the page as received.
 */
export type Read = {

	readonly url: string
	readonly snapshot: Snapshot
	readonly document: Markdown

}

/**
 * A source page the source failed to serve, along with the address the scan listed it under.
 */
export type Failed = {

	readonly url: string
	readonly failure: Failure

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a cleaner reading the main content of a page.
 *
 * Clears the page of the noise that changes on every request, drops navigation and listings, and renders what is left
 * as markdown, with oversized inline assets reduced to placeholders.
 *
 * @returns A cleaner converting a served page into the markdown rendering of its main content
 */
export function main(): Cleaner {
	return location => responses => pipe(
		(items(responses))
		(html(location))
		(denoise(unbust, unfeed))
		(focus())
		(untag({ embedded: Embedded }))
	);
}

/**
 * Creates a source page reader.
 *
 * Fetches each page and reads it with `clean` from the snapshot taken of it, so that what is kept of a page is exactly
 * what its document was read from. A page the source fails to serve yields a {@link Failed} page stating why, and a
 * page `clean` reads nothing from yields nothing, so one page costs that page alone.
 *
 * @param clean The cleaner reading served pages into documents
 *
 * @returns A task converting a feed of page addresses into a feed of pages read or failed, at most one per address
 */
export function read(clean: Cleaner): Task<string, Read | Failed> {
	return urls => pipe(
		(items(urls))
		(map(url => pipe(
			(items([url]))
			(fetch())
			(when<Response, Optional<Read | Failed>>(response => response.ok,
				map(async response => {

					const taken = await snapshot(url, response);
					const document = await restore(clean, taken);

					return document === undefined ? undefined : immutable({ url, snapshot: taken, document });

				}),
				responses => pipe(
					(items(responses))
					(failure())
					(map(failure => immutable({ url, failure })))
				)
			))
			(find())
		)))
		(trim())
	);
}

/**
 * Reads a snapshot into a document.
 *
 * @param clean The cleaner reading served pages into documents
 * @param snapshot The page as received
 *
 * @returns A promise resolving to the document `clean` reads from `snapshot`; `undefined` if it reads none
 */
export async function restore(clean: Cleaner, snapshot: Snapshot): Promise<Optional<Markdown>> {
	return pipe(
		(items([replay(snapshot)]))
		(clean(snapshot.location))
		(find())
	);
}

/**
 * Checks whether a page was read.
 *
 * @param read The outcome of reading a page
 *
 * @returns true if `read` carries the document of a page; false if it carries the failure of its request
 */
export function isRead<R extends Read>(read: R | Failed): read is R {
	return "document" in read;
}
