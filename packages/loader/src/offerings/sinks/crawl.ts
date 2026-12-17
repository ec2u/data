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

import { getAcademicYear } from "@ec2u/data-shared/offerings/index.js";
import type { Markdown } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import { type Delta, settle, type Tally } from "@grafctory/data-store";
import { pipe, type Sink } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { filter, flat, fork, map, tee, trim } from "@grafctory/flow/tasks";
import { digest } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { main } from "../../_/clean.js";
import { allowance } from "../../_/sync/index.js";
import { type Failed, isRead, type Read, read } from "../../_/sync/read.js";
import { delist, filed } from "../../_/sync/records.js";
import { tracker } from "../../_/sync/track.js";
import { extract } from "../tasks/extract.js";
import { complete, date, type Draft, identify, named, retract, stated } from "./sync.js";


const retrieval = 10; // the number of pages fetched at the same time from the source site // !!! as option
const analysis = 10; // the number of pages analysed at the same time by the model // !!! as option


const logger = log(import.meta.url);


/**
 * An offering page listed by a source, along with what the listing itself states about the offering.
 *
 * The seed names the offering, keyed by what the listing calls it, usually the page address, and states the facts the
 * listing gives; the page supplies the rest. A fact the seed states is never overridden by what is read from the page.
 */
export type Lead = {

	readonly url: string
	readonly seed: Draft

}

/**
 * The main content of an offering page, along with the lead listing it and the fingerprint it is recorded with.
 */
export type Page = {

	readonly lead: Lead
	readonly document: Markdown
	readonly hash: string

}

/**
 * An offering page as read, along with the lead listing it and the page as received.
 */
type Leaf = Page & Read;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a sink keeping the offerings a source describes one per web page in line with a crawl of those pages.
 *
 * The scan is the feed of leads, each naming the offering its page describes. Leads are dated as the sync sink dates
 * drafts, so a page stating no academic year names an offering in the year current at retrieval. Every page is read for
 * its main content, cleared of the noise that changes on every request, and judged against the record kept of it over
 * its seed, as {@link tracker} describes: a page reading as it did when its offering was last extracted costs a fetch
 * and no model call, whatever became of that offering, and one that keeps reading differently is extracted at growing
 * intervals. Several leads listing the same page each keep a record of their own. A page read before records were kept
 * is recognised by the fingerprint recorded with its offering, and is not extracted again. The remaining pages are
 * admitted to extraction through the day's {@link allowance} of the source. The offering of each admitted page is
 * extracted from its content over its seed, then completed and stated as the sync sink does, one at a time, and the
 * attempt is recorded with the page whether or not it yielded an offering. A run cut short thus keeps what it has
 * stated, and a page whose offering is dropped along the way is not extracted again on every run.
 *
 * Pages past the allowance are left as they stand for a later day: the run states everything else and then fails, so
 * it is reported like any other failed run. Under `force` the page records are ignored, so the source counts as not
 * held yet: every page is extracted and stated afresh, without limit and with no account kept of what is extracted.
 *
 * A page the source fails to serve is left to the next run, even if the source answers that the page is gone: the
 * failed request is recorded with the page, and is neither content nor a change. While the page stays in the scan,
 * the offering the store holds for it is kept rather than retracted. The offerings the store holds for the source and
 * the scan never named are retracted once the scan has been drawn whole, along with the records of the pages no
 * longer listed. A scan naming too few of them points to a broken source rather than an emptied one: it retracts
 * nothing, as {@link retract} and {@link delist} describe, and the rest of the run still goes through.
 *
 * @param source The identifier of the source listing the offerings
 *
 * @param options The options governing how pages are stated
 * @param options.force Whether every page is extracted afresh, ignoring the page records and the extraction allowance
 * of the source, as needed after a change to the extraction prompt that unchanged pages would otherwise never pick
 * up; defaults to `false`
 * @param options.pipeline The name of the pipe running the sink, labelling its model calls so their cost is charged to
 * it
 *
 * @returns A sink drawing a feed of offering leads and resolving to a tally of what it did
 *
 * @throws {@link !RangeError RangeError} While the feed is consumed, if the store rejects an offering as invalid, with
 * the offerings stated before the failure kept exactly as they were written, each committed on its own
 *
 * @throws {@link !RangeError RangeError} After stating everything else, if the extraction allowance of the source
 * refused any page, leaving it for a later day
 */
export function crawl(source: Reference, {

	force = false,
	pipeline

}: {

	readonly force?: boolean
	readonly pipeline: string

}): Sink<Lead, Tally> {

	const year = getAcademicYear(new Date()); // taken once, so a run straddling the rollover dates all leads alike

	const origin = filed(pipeline);

	return async leads => {

		const pages = tracker<Leaf>({
			source: origin,
			pipeline,
			force,
			clean: main(),
			key: ({ lead, document }) => fingerprint(lead.seed, document),
			known: force ? new Set<string>() : stated(source) // pages read before records were kept
		});

		const quota = allowance({ source: pipeline, stored: pages.held });

		const draft = extract(pipeline);
		const finish = complete(source, pipeline);

		async function attempt(page: Leaf): Promise<readonly Delta[]> {

			const deltas = await pipe(
				(items([page]))
				(draft)
				(finish)
				(toArray())
			);

			// recorded last, so a run cut short never leaves a record claiming an offering that was not stated

			return [...deltas, pages.attempted(page, deltas.length > 0, filing(page.lead))];

		}

		const tally = await pipe(
			(items(leads))
			(map(lead => immutable({ ...lead, seed: date(lead.seed, year) })))
			(filter(identified))
			(tee(
				leads => pipe(
					(items(leads))
					(fork(retrieval, leads => pipe(
						(items(leads))
						(flat(map(scan)))
						(map(read => pages.judge(read, filing(read.lead))))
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
							(quota.admit(({ lead, hash }) => ({ entry: lead.url, current: hash })))
							(fork(analysis, pages => pipe(
								(items(pages))
								(flat(map(async page => items(await attempt(page)))))
							)))
						)
					))
				),
				leads => pipe(
					(items(leads))
					(flat(map(({ seed }) => named(source, seed))))
					(retract(source))
				),
				leads => pipe(
					(items(leads))
					(map(filing))
					(delist(origin))
				)
			))
			(settle())
		);

		pages.close();
		quota.close(); // what the run was admitted to state is committed: a refused page now fails it

		return tally;

	};


	/**
	 * Names the record of the page a lead lists: several leads may share a page, each reading it over its own seed,
	 * so the record is named after the lead rather than after the address of the page.
	 */
	function filing({ url, seed }: Lead): string {
		return `${origin}/${digest({ url, offering: identify(seed) ?? seed.key })}`;
	}

	function identified({ url, seed }: Lead): boolean {

		if ( identify(seed) === undefined ) {

			logger.warning`unidentified ${seed.kind} <${seed.key}> listed at <${url}>`;

			return false;

		} else {

			return true;

		}

	}

	function scan(lead: Lead) {
		return pipe(
			(items([lead.url]))
			(read(main()))
			(map((read): Leaf | Failed & { readonly lead: Lead } => isRead(read)
				? immutable({ ...read, lead, hash: fingerprint(lead.seed, read.document) })
				: immutable({ ...read, lead })
			))
		);
	}

}

/**
 * Computes the fingerprint an offering page is recorded with.
 *
 * The fingerprint covers the page content along with the seed, so that a change to what the listing states about the
 * offering, its academic year included, restates it as surely as a change to the page itself.
 *
 * @param seed The seed of the lead listing the page
 * @param document The main content of the page
 *
 * @returns The fingerprint of `document` and `seed`
 */
export function fingerprint(seed: Draft, document: Markdown): string {
	return digest({ seed, document });
}
