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

import type { Partner } from "@ec2u/data-shared/index.core.js";
import type { Markdown } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import { pipe, type Sink } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { filter, flat, fork, map, tee, when } from "@grafctory/flow/tasks";
import { digest } from "@grafctory/mime-json";
import { denoise, focus, html, untag } from "@grafctory/mime-xml";
import { settle, type Tally } from "@grafctory/data-store";
import { fetch } from "@grafctory/data-url";
import { type Failure, failure } from "../../pages/failure.js";
import { allowance } from "../../allowance.js";
import { Embedded } from "../../pages/render.js";
import { unbust } from "../../pages/umea.js";
import { extract } from "../tasks/extract.js";
import { complete, retract, stated } from "./sync.js";


const retrieval = 10; // the number of pages fetched at the same time from the source site // !!! as option
const analysis = 10; // the number of pages analysed at the same time by the model // !!! as option


/**
 * The main content of a unit page, along with the address the scan listed it under.
 *
 * The address names the unit the page describes, so it travels with the content rather than being read back from it:
 * what a page says about its own address is data, not identity, and redirects never rename the unit.
 */
export type Page = {

	readonly url: string
	readonly document: Markdown

}

/**
 * A unit page the source failed to serve, along with the address the scan listed it under.
 */
type Failed = {

	readonly url: string
	readonly failure: Failure

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a sink keeping the units a university describes one per web page in line with a crawl of those pages.
 *
 * The scan is the feed of page addresses, each naming the unit its page describes. Every page is read for its main
 * content, cleared of the noise that changes on every request, and a page whose content digest matches the one
 * recorded with the unit the store already holds is skipped before extraction, so an unchanged page costs a fetch and
 * no model call. The remaining pages are admitted to extraction through the day's {@link allowance} of the source.
 * The unit of each admitted page is extracted from its content, then completed and stated as {@link complete}
 * describes, one at a time, so a run cut short keeps what it has stated and the next one carries on with the pages
 * whose units are still missing or out of date.
 *
 * Pages past the allowance are left as they stand for a later day: the run states everything else and then fails, so
 * it is reported like any other failed run. Under `force` the stored digests are ignored, so the source counts as not
 * held yet: every page is extracted and stated afresh, without limit and with no account kept of what is extracted.
 *
 * A page the source fails to serve states nothing and is left to the next run, even if the source answers that the
 * page is gone: a failed request is neither content nor a change. While the page stays in the scan, the unit the store
 * holds for it is kept rather than retracted. The units the store holds for the university and the scan never named
 * are retracted as {@link retract} describes, once the scan has been drawn whole.
 *
 * @param university The university the units are attributed to
 *
 * @param options The options governing how pages are stated
 * @param options.force Whether every page is extracted afresh, ignoring the digests of stored units and the extraction
 * allowance of the source, as needed after a change to the extraction prompt that unchanged pages would otherwise
 * never pick up; defaults to `false`
 * @param options.pipeline The name of the pipe running the sink, labelling its model calls so their cost is charged to it
 *
 * @returns A sink drawing a feed of unit page addresses and resolving to a tally of what it did
 *
 * @throws {@link !RangeError RangeError} While the feed is consumed, if the run would leave in place less than three
 * quarters of the stored units, or if the store rejects a unit as invalid, with the units already stated kept
 *
 * @throws {@link !RangeError RangeError} After stating everything else, if the extraction allowance of the source
 * refused any page, leaving it for a later day
 */
export function crawl(university: Partner, {

	force = false,
	pipeline

}: {

	readonly force?: boolean
	readonly pipeline: string

}): Sink<string, Tally> {

	return async urls => {

		const digests = Promise.resolve(force ? new Set<string>() : stated(university));

		const quota = allowance({ source: pipeline, stored: digests.then(digests => digests.size) });

		const tally = await pipe(
			(items(urls))
			(tee(
				urls => pipe(
					(items(urls))
					(fork(retrieval, urls => pipe(
						(items(urls))
						(flat(map(read)))
						(filter(isPage))
					)))
					(filter(async ({ document }) => !(await digests).has(digest(document))))
					(quota.admit(({ url, document }) => ({ entry: url, current: digest(document) })))
					(fork(analysis, pages => pipe(
						(items(pages))
						(extract(university, pipeline))
					)))
					(complete(university, pipeline))
				),
				urls => pipe(
					(items(urls))
					(retract(university))
				)
			))
			(settle())
		);

		quota.close(); // what the run was admitted to state is committed: a refused page now fails it

		return tally;

	};


	function read(url: string) {
		return pipe(
			(items([url]))
			(fetch())
			(when<Response, Page | Failed>(response => response.ok,
				responses => pipe(
					(items(responses))
					(html())
					(denoise(unbust))
					(focus())
					(untag({ embedded: Embedded }))
					(map(document => immutable({ url, document })))
				),
				responses => pipe(
					(items(responses))
					(failure())
					(map(failure => immutable({ url, failure })))
				)
			))
		);
	}

	function isPage(read: Page | Failed): read is Page {
		return "document" in read;
	}

}
