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

import { isNumber, isString } from "@grafctory/core";
import { all, test, type Validator } from "@grafctory/core/trace";
import { NetworkError } from "@grafctory/http";
import type { Resource } from "@grafctory/qest/state";


/**
 * Checks that the times of a page follow one another.
 *
 * A fetch is a successful check, so it falls no later than the last check. A change is found by a fetch,
 * so it falls no later than the last fetch. Times falling at the same moment are accepted, as on a first fetch.
 */
export const timeline: Validator<Resource> = all(

	test(({ checked, fetched }) =>
		!isString(fetched) || isString(checked) && fetched <= checked
		|| ["fetched after the last check"]
	),

	test(({ fetched, changed }) =>
		!isString(changed) || isString(fetched) && changed <= fetched
		|| ["changed after the last fetch"]
	)

);

/**
 * Checks that the last request agrees with its status.
 *
 * A status is stated only once the page was checked. A successful status marks the last check as the last fetch and
 * states no error, while any other status leaves the last fetch behind. A network error always states its cause.
 */
export const outcome: Validator<Resource> = all(

	test(({ status, checked }) =>
		!isNumber(status) || isString(checked)
		|| ["status stated with no check"]
	),

	test(({ status, checked, fetched }) =>
		successful(status) === (isString(checked) && fetched === checked)
		|| ["status disagreeing with the last fetch"]
	),

	test(({ status, error }) =>
		error === undefined || !successful(status)
		|| ["error stated on a successful status"]
	),

	test(({ status, error }) =>
		status !== NetworkError || error !== undefined
		|| ["network error stated with no cause"]
	)

);

/**
 * Checks that the body of a page is kept once it was fetched, and only then.
 */
export const content: Validator<Resource> = test(({ body, fetched }) =>
	(body === undefined) === (fetched === undefined)
	|| ["body disagreeing with the last fetch"]
);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Checks whether a status reports a successful request.
 */
function successful(status: unknown): boolean {
	return isNumber(status) && status >= 200 && status < 300;
}
