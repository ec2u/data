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
import { find, toArray, toMap } from "@grafctory/flow/sinks";
import { filter, flat, fork, map, mix, tee, when } from "@grafctory/flow/tasks";
import { digest } from "@grafctory/mime-json";
import { validate } from "@grafctory/mime-jsonld";
import { delta, type Delta, lookup, retire, settle, type Tally } from "@grafctory/data-store";
import type { Failure } from "../../pages/failure.js";
import { Page, pages as directory, Pages } from "../../pages/index.js";
import { type Allowance, allowance } from "../../allowance.js";
import { classify } from "../tasks/classify.js";
import { convert } from "../tasks/convert.js";
import { extract, type Retrieved } from "../tasks/extract.js";
import { harvest } from "../tasks/harvest.js";


const retrieval = 10; // the number of pages fetched at the same time from the source site // !!! as option
const analysis = 10; // the number of pages analysed at the same time by the model // !!! as option

const survival = 0.5; // the smallest fraction of the stored events a single run must leave in place // !!! as option

const backoff = 30; // the most days a failing page waits before it is read again


/**
 * An event page the source failed to serve, along with the address the scan listed it under.
 */
type Failed = {

	readonly url: string
	readonly failure: Failure

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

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

		const stored = Promise.resolve(force ? new Map<string, never>() : recorded());

		const quota = allowance({ source: pipeline, stored: stored.then(stored => stored.size) });

		const tally = await pipe(
			(items(urls))
			(tee(
				insert(stored, quota),
				delist()
			))
			(mix(
				define(),
				expire()
			))
			(settle())
		);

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

	function recorded() {
		return pipe(
			(lookup({

				virtual: true, // page records are listed by no stored directory

				entry: directory.id,
				shape: Pages,

				model: { resources: { id: {}, digest: {}, fetched: {}, crawled: {}, "?source": [publisher.id] } } // !!! DSL

			}))
			(toMap(page => page.id))
		);
	}

	function insert(stored: ReturnType<typeof recorded>, quota: Allowance): Task<URLLike, Delta> {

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

			const today = new Date().toISOString().slice(0, 10);


			function isRetrieved(read: Retrieved | Failed): read is Retrieved {
				return "document" in read;
			}

			async function pending({ url, document }: Retrieved) {
				return isPending((await stored).get(url), digest(document), today);
			}

			async function attempt(page: Retrieved) {
				return {
					page,
					payloads: await pipe(
						(items([page]))
						(extract(pipeline))
						(classify(pipeline))
						(toArray())
					)
				};
			}

			async function record({ page: { url, document }, payloads }: Awaited<ReturnType<typeof attempt>>): Promise<Delta> {

				// a page yielding nothing keeps the day of its last success, so it waits before it is read again

				const crawled = payloads.length > 0 ? today : (await stored).get(url)?.crawled;

				return delta(url, Page, immutable({
					id: url,
					source: publisher.id,
					digest: digest(document),
					fetched: today,
					...(crawled === undefined ? {} : { crawled })
				}));

			}


			// a page travels with the address the scan listed it under, which names the event it states: what the
			// page says about its own address is data, not identity, and the two branches must agree on the name

			return pipe(urls
				(fork(retrieval, urls => pipe(
					(items(urls))
					(flat(map(url => pipe(
						(items([url]))
						(harvest())
						(map((read): Retrieved | Failed => isString(read)
							? { url: String(url), document: read }
							: { url: String(url), failure: read }
						))
					))))
					(filter(isRetrieved)) // a failed request is no content and no change: its page is left alone
					(filter(pending))
				)))
				(quota.admit(async ({ url, document }) => ({
					entry: url,
					stored: (await stored).get(url)?.digest,
					current: digest(document)
				})))
				(fork(analysis, retrieved => pipe(
					(items(retrieved))
					(map(attempt))
					(tee(
						attempts => pipe( // every page read states its digest, so the crawl won't offer it again
							(items(attempts))
							(map(record))
						),
						attempts => pipe(
							(items(attempts))
							(flat(map(({ payloads }) => items(payloads))))
							(when(payload => payload.publishable,
								publishable => pipe(
									(items(publishable))
									(convert(publisher, city))
									(map(event =>
										delta(event.id, Event, event)
									))
								),
								withdrawn => pipe( // a page not worth publishing withdraws the event it once stated
									(items(withdrawn))
									(map(({ url }) =>
										delta(getEventId(url), Event, null)
									))
								))
							)
						)
					))
				)))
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

	function delist(): Task<URLLike, Delta> {

		return urls => {

			const existing = pipe(
				(lookup({

					virtual: true,

					entry: directory.id,
					shape: Pages,

					model: { resources: { id: {}, "?source": [publisher.id] } }

				}))
				(map(page => page.id))
			);

			return pipe(
				(items(urls))
				(map(String))
				(retire({ survival, existing }))
				(flat(map(url => items([ // a page the source no longer lists takes its event with it
					delta(url, Page, null),
					delta(getEventId(url), Event, null)
				]))))
			);

		};

	}

}

/**
 * Checks whether a page is to be read again.
 *
 * A page is current, and skipped, while its last reading succeeded and the digest stored with it matches its document.
 * A page whose last reading failed is read again once the days since that reading reach the days the failure has lasted
 * since the last success, kept between 1 and 30, so a page failing on every run is read at growing intervals and one
 * that never succeeded is read once a month; a transient failure clears on the next reading.
 *
 * @param page The state stored for the page, if any
 * @param digest The digest of the document the page carries now
 * @param today The day of the run, as an ISO date
 *
 * @returns `true` if the page is to be read
 */
export function isPending(page: undefined | Readonly<{

	digest: string
	fetched?: string
	crawled?: string

}>, digest: string, today: string): boolean {

	if ( page === undefined ) {

		return true;

	} else if ( page.fetched === undefined || page.fetched === page.crawled ) {

		return page.digest !== digest;

	} else {

		const lasted = page.crawled === undefined ? backoff : days(page.crawled, page.fetched);

		return days(page.fetched, today) >= Math.min(Math.max(lasted, 1), backoff);

	}

}


function days(from: string, to: string): number {
	return Math.round((Date.parse(to)-Date.parse(from))/(24*60*60*1000));
}
