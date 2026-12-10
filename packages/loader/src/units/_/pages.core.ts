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

import { isNumber, isString, type Optional } from "@grafctory/core";
import { all, fail, type Trace } from "@grafctory/core/trace";
import { NetworkError } from "@grafctory/http";
import type { Resource } from "@grafctory/qest/state";


/**
 * Checks that the times of a page follow one another: a fetch is a check, and a change is found by a fetch.
 */
export function timeline(page: Resource): Optional<Trace> {

	const checked = isString(page.checked) ? page.checked : undefined;
	const fetched = isString(page.fetched) ? page.fetched : undefined;
	const changed = isString(page.changed) ? page.changed : undefined;

	return all(
		fetched !== undefined && (checked === undefined || fetched > checked)
			&& fail(["fetched after the latest check"]),
		changed !== undefined && (fetched === undefined || changed > fetched)
			&& fail(["changed after the latest fetch"])
	)(page);

}

/**
 * Checks that the outcome of the latest request agrees with its status: a successful status is the latest fetch, and
 * a network error states its cause.
 */
export function outcome(page: Resource): Optional<Trace> {

	const status = isNumber(page.status) ? page.status : undefined;
	const checked = isString(page.checked) ? page.checked : undefined;
	const fetched = isString(page.fetched) ? page.fetched : undefined;
	const successful = status !== undefined && status >= 200 && status < 300;

	return all(
		status !== undefined && checked === undefined && fail(["status stated with no check"]),
		successful !== (checked !== undefined && fetched === checked)
			&& fail(["status disagreeing with the latest fetch"]),
		page.error !== undefined && successful && fail(["error stated on a successful status"]),
		status === NetworkError && page.error === undefined && fail(["network error stated with no cause"])
	)(page);

}

/**
 * Checks that the content of a page is kept whole, and only once it was fetched.
 */
export function content(page: Resource): Optional<Trace> {

	const stated = [page.source, page.content, page.digest].map(value => value !== undefined);

	return all(
		stated.some(value => value !== stated[0]) && fail(["content stated in part"]),
		stated[0] !== (page.fetched !== undefined) && fail(["content disagreeing with the latest fetch"])
	)(page);

}
