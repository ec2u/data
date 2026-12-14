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

import { Event, Events, events, getEventId, isStaleEvent, Publisher } from "@ec2u/data-shared/events/index.js";
import { getPartner } from "@ec2u/data-shared/index.core.js";
import { University } from "@ec2u/data-shared/universities/index.js";
import { isString, type URLLike } from "@grafctory/core";
import { immutable } from "@grafctory/core/values";
import { type Feed, pipe, type Sink, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { find, toArray } from "@grafctory/flow/sinks";
import { distinct, filter, flat, fork, map, mix, tee, trim, when } from "@grafctory/flow/tasks";
import { digest } from "@grafctory/mime-json";
import { validate } from "@grafctory/mime-jsonld";
import { delta, type Delta, lookup, settle, type Tally } from "@grafctory/data-store";
import { type Allowance, allowance } from "../../_1/sync/allowance.js";
import { type Read, read } from "../../_1/sync/read.js";
import { address, delist } from "../../_1/sync/records.js";
import { type Tracker, tracker } from "../../_1/sync/track.js";
import { classify } from "../tasks/classify.js";
import { convert } from "../tasks/convert.js";
import { extract } from "../tasks/extract.js";
import { harvest } from "../tasks/harvest.js";


const retrieval = 10; // the number of pages fetched at the same time from the source site // !!! as option
const analysis = 10; // the number of pages analysed at the same time by the model // !!! as option

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a sink keeping the events a publisher describes one per web page in line with a crawl of those pages.
 *
 * The scan is the feed of page addresses, each naming the event its page describes. Every page is read with the
 * {@link harvest} cleaner and judged against the record kept of it, as {@link tracker} describes: a page reading as
 * it did when its event was last extracted costs a fetch and no model call, whatever became of that event, and one
 * that keeps reading differently is extracted at growing intervals. The remaining pages are admitted to extraction
 * through the day's {@link allowance} of the source. The event of each admitted page is extracted and classified. An
 * event worth publishing is stated, and a page that is no longer worth publishing withdraws the event it once stated
 * from the dataset. The attempt is then recorded with the page, after what it stated: it succeeded only if the page
 * stated or withdrew an event, so a page whose event the published shape rejects is tried again on a later run.
 *
 * Pages past the allowance are left as they stand for a later day: the run states everything else and then fails, so
 * it is reported like any other failed run. Under `force` the page records are ignored, so the source counts as not
 * held yet: every page is extracted and stated afresh, without limit and with no account kept of what is extracted.
 *
 * A page the source fails to serve is left to the next run: the failed request is recorded with the page, and is
 * neither content nor a change. The records of the pages the scan no longer lists are retracted along with their
 * events, once the scan has been drawn whole and as {@link delist} describes. The events of the university of the
 * publisher that are over are retracted on every run, whether or not their pages are still listed.
 *
 * @param options The options governing how pages are stated
 * @param options.force Whether every page is extracted afresh, ignoring both the page records and the extraction
 * allowance of the source; defaults to `false`
 * @param options.publisher The publisher the pages are listed by, stated along with its events
 * @param options.pipeline The name of the pipe running the sink, which the cost of its model calls is charged to
 *
 * @returns A sink drawing a feed of event page addresses and resolving to a tally of what it did
 *
 * @throws {@link !RangeError RangeError} After stating everything else, if the extraction allowance of the source
 * refused any page, leaving it for a later day
 */
export function sync({

	force = false,

	publisher,

	pipeline

}: {

	readonly force?: boolean

	readonly publisher: Publisher

	readonly pipeline: string

}): Sink<URLLike, Tally> {

	return async urls => {

		const harvested = new Date().toISOString();

		const pages = tracker<Read>({
			source: publisher.id,
			pipeline,
			force,
			clean: harvest(),
			key: ({ document }) => digest(document)
		});

		const quota = allowance({ source: pipeline, stored: pages.held });

		const tally = await pipe(
			(items(urls))
			(tee(
				insert(pages, quota, harvested),
				retract()
			))
			(mix(
				define(),
				expire()
			))
			(settle())
		);

		pages.close();
		quota.close(); // what the run was admitted to state is committed: a refused page now fails it

		return tally;

	};


	function define(): Feed<Delta> {

		return pipe(
			(items([publisher]))
			(validate(Publisher))
			(map(publisher =>
				delta(publisher.id, Publisher, publisher)
			))
		);

	}

	function insert(pages: Tracker<Read>, quota: Allowance, harvested: string): Task<URLLike, Delta> {

		// a city is named as it is known locally, the way documents name the cities they place venues in

		const { locale } = getPartner(publisher.university);

		const city = pipe(
			(lookup({

				entry: publisher.university,
				shape: University,

				model: { city: { label: { [locale]: {} } } }

			}))
			(map(({ city: { label } }) => isString(label) ? label : label[locale]))
			(find())
		);

		return urls => {

			async function attempt(page: Read): Promise<readonly Delta[]> {

				const deltas = await pipe(
					(items([page]))
					(extract(pipeline))
					(classify(pipeline))
					(when(payload => payload.publishable,
						publishable => pipe(
							(items(publishable))
							(convert(publisher, city))
							(map(event =>
								delta(event.id, Event, { ...event, harvested })
							))
						),
						withdrawn => pipe( // a page not worth publishing withdraws the event it once stated
							(items(withdrawn))
							(map(({ url }) =>
								delta(getEventId(url), Event, null)
							))
						))
					)
					(toArray())
				);

				// succeeded only if a delta survived conversion, so a page whose event the published shape rejects
				// is tried again; recorded last, so a run cut short never leaves a record claiming an unstated event

				return [...deltas, pages.attempted(page, deltas.length > 0)];

			}


			// a page travels with the address the scan listed it under, which names the event it states: what the
			// page says about its own address is data, not identity, and the two branches must agree on the name

			return pipe(
				(items(urls))
				(map(String))
				(distinct()) // a page the scan lists again is neither fetched nor judged twice
				(fork(retrieval, urls => pipe(
					(items(urls))
					(read(harvest()))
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
						(fork(analysis, retrieved => pipe(
							(items(retrieved))
							(flat(map(async page => items(await attempt(page)))))
						)))
					)
				))
			);

		};

	}

	function expire(): Feed<Delta> {

		// an event stored while it was still to come goes stale on its own, leaving its source page untouched,
		// so the crawl never offers it again and the sweep reads the dataset rather than the source

		return pipe(
			(lookup({

				entry: events.id,
				shape: Events,

				model: {
					resources: {
						id: {},
						startDate: {},
						endDate: {},
						"?university": [publisher.university] // !!! filter on publisher // !!! DSL
					}
				}

			}))
			(filter(isStaleEvent))
			(map(event =>
				delta(event.id, Event, null)
			))
		);

	}

	function retract(): Task<URLLike, Delta> {
		return urls => pipe(
			(items(urls))
			(map(String))
			(delist(publisher.id, id => [ // a page the source no longer lists takes its event with it
				delta(getEventId(address(id)), Event, null)
			]))
		);
	}

}
