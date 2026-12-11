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
import { type Delta, settle, type Tally } from "@grafctory/data-store";
import { pipe, type Sink } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { distinct, flat, fork, map, tee, trim } from "@grafctory/flow/tasks";
import { digest } from "@grafctory/mime-json";
import { main } from "../../_1/clean.js";
import { allowance } from "../../_1/sync/allowance.js";
import { type Read, read } from "../../_1/sync/read.js";
import { delist, filed } from "../../_1/sync/records.js";
import { tracker } from "../../_1/sync/track.js";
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


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a sink keeping the units a university describes one per web page in line with a crawl of those pages.
 *
 * The scan is the feed of page addresses, each naming the unit its page describes. Every page is read for its main
 * content, cleared of the noise that changes on every request, and judged against the record kept of it, as
 * {@link tracker} describes: a page reading as it did when its unit was last extracted costs a fetch and no model
 * call, whatever became of that unit, and one that keeps reading differently is extracted at growing intervals. A page
 * read before records were kept is recognised by the digest recorded with its unit, and is not extracted again. The
 * remaining pages are admitted to extraction through the day's {@link allowance} of the source. The unit of each
 * admitted page is extracted from its content, then completed and stated as {@link complete} describes, one at a
 * time, and the attempt is recorded with the page whether or not it yielded a unit, so a run cut short keeps what it
 * has stated and a page whose unit is dropped along the way is not extracted again on every run.
 *
 * Pages past the allowance are left as they stand for a later day: the run states everything else and then fails, so
 * it is reported like any other failed run. Under `force` the page records are ignored, so the source counts as not
 * held yet: every page is extracted and stated afresh, without limit and with no account kept of what is extracted.
 *
 * A page the source fails to serve is left to the next run, even if the source answers that the page is gone: the
 * failed request is recorded with the page, and is neither content nor a change. While the page stays in the scan,
 * the unit the store holds for it is kept rather than retracted. The units the store holds for the university and the
 * scan never named are retracted once the scan has been drawn whole, along with the records of the pages no longer
 * listed. A scan naming too few of them points to a broken source rather than an emptied one: it retracts nothing,
 * as {@link retract} and {@link delist} describe, and the rest of the run still goes through.
 *
 * @param university The university the units are attributed to
 *
 * @param options The options governing how pages are stated
 * @param options.force Whether every page is extracted afresh, ignoring the page records and the extraction allowance
 * of the source, as needed after a change to the extraction prompt that unchanged pages would otherwise never pick
 * up; defaults to `false`
 * @param options.pipeline The name of the pipe running the sink, labelling its model calls so their cost is charged to
 * it
 *
 * @returns A sink drawing a feed of unit page addresses and resolving to a tally of what it did
 *
 * @throws {@link !RangeError RangeError} While the feed is consumed, if the store rejects a unit as invalid, with the
 * units stated before the failure kept exactly as they were written, each committed on its own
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

	const source = filed(pipeline);

	return async urls => {

		const pages = tracker<Read>({
			source,
			pipeline,
			force,
			clean: main(),
			key: ({ document }) => digest(document),
			known: force ? new Set<string>() : stated(university) // pages read before records were kept
		});

		const quota = allowance({ source: pipeline, stored: pages.held });

		const draft = extract(university, pipeline);
		const finish = complete(university, pipeline);

		async function attempt(page: Read): Promise<readonly Delta[]> {

			const deltas = await pipe(
				(items([page]))
				(draft)
				(finish)
				(toArray())
			);

			// recorded last, so a run cut short never leaves a record claiming a unit that was not stated

			return [...deltas, pages.attempted(page, deltas.length > 0)];

		}

		const tally = await pipe(
			(items(urls))
			(tee(
				urls => pipe(
					(items(urls))
					(distinct(String)) // a page the scan lists again is neither fetched nor judged twice
						(fork(retrieval, urls => pipe(
							(items(urls))
							(read(main()))
							(map(read => pages.judge(read)))
						)))
						(tee(
							judged => pipe( // what a reading settles about the record of its page with no extraction
								(items(judged))
								(flat(map(({ deltas }) => items(deltas))))
							),
							judged => pipe(
								(items(judged))
								(map(({ page }) => page))
								(trim())
								(quota.admit(({ url, document }) => ({ entry: url, current: digest(document) })))
								(fork(analysis, pages => pipe(
									(items(pages))
									(flat(map(async page => items(await attempt(page)))))
								)))
							)
						))
				),
				urls => pipe(
					(items(urls))
					(retract(university))
				),
				urls => pipe(
					(items(urls))
					(delist(source))
				)
			))
			(settle())
		);

		pages.close();
		quota.close(); // what the run was admitted to state is committed: a refused page now fails it

		return tally;

	};

}
