/*
 * Copyright © 2026 Metreeca srl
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
 * Consistency rules of web page records.
 *
 * Holds the cross-member validators of the web page shape, so that a page record that contradicts itself is refused
 * by the store on insertion, rather than stored and later read back by a pipeline as a plausible page.
 *
 * @module
 */

import { isNumber, isString, type Optional } from "@grafctory/core";
import { all, fail, type Trace } from "@grafctory/core/trace";
import { NetworkError } from "@grafctory/http";
import type { Resource } from "@grafctory/qest/state";


/**
 * Checks that the times of a page follow one another.
 *
 * A fetch is a successful check, so it falls no later than the last check. A change is found by a fetch,
 * so it falls no later than the last fetch. Times falling at the same moment are accepted, as on a first fetch.
 *
 * @param page The page record to check
 *
 * @returns A trace naming the times out of order, or `undefined` if they follow one another
 */
export function timeline(page: Resource): Optional<Trace> {

	const checked = isString(page.checked) ? page.checked : undefined;
	const fetched = isString(page.fetched) ? page.fetched : undefined;
	const changed = isString(page.changed) ? page.changed : undefined;

	return all(
		fetched !== undefined && (checked === undefined || fetched > checked)
			&& fail(["fetched after the last check"]),
		changed !== undefined && (fetched === undefined || changed > fetched)
			&& fail(["changed after the last fetch"])
	)(page);

}

/**
 * Checks that the last request agrees with its status.
 *
 * A status is stated only once the page was checked. A successful status marks the last check as the last fetch and
 * states no error, while any other status leaves the last fetch behind. A network error always states its cause.
 *
 * @param page The page record to check
 *
 * @returns A trace naming the disagreements, or `undefined` if the status agrees with the last request
 */
export function outcome(page: Resource): Optional<Trace> {

	const status = isNumber(page.status) ? page.status : undefined;
	const checked = isString(page.checked) ? page.checked : undefined;
	const fetched = isString(page.fetched) ? page.fetched : undefined;
	const successful = status !== undefined && status >= 200 && status < 300;

	return all(
		status !== undefined && checked === undefined && fail(["status stated with no check"]),
		successful !== (checked !== undefined && fetched === checked)
			&& fail(["status disagreeing with the last fetch"]),
		page.error !== undefined && successful && fail(["error stated on a successful status"]),
		status === NetworkError && page.error === undefined && fail(["network error stated with no cause"])
	)(page);

}

/**
 * Checks that the snapshot of a page is kept once it was fetched, and only then.
 *
 * @param page The page record to check
 *
 * @returns A trace naming the disagreement, or `undefined` if the snapshot agrees with the last fetch
 */
export function content(page: Resource): Optional<Trace> {

	return (page.snapshot !== undefined) !== (page.fetched !== undefined)
		? fail(["snapshot disagreeing with the last fetch"])(page)
		: undefined;

}
