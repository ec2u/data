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
import type { Task } from "@grafctory/flow";
import { map } from "@grafctory/flow/tasks";


/**
 * The statuses a source answers with for a page it no longer has.
 */
const Missing: ReadonlySet<number> = new Set([404, 410]);

/**
 * Matches a `Proxy-Status` field stating an error, as carried by a response standing in for a missing answer.
 *
 * @see {@link https://www.rfc-editor.org/rfc/rfc9209#section-2.1.2 RFC 9209 § 2.1.2 - error}
 */
const ProxyError = /;\s*error=/;


/**
 * The outcome of a request a source did not answer with a page.
 *
 * A failed request is evidence about the request alone: it is never content, never a change to the page and, unless
 * the source itself says the page is `missing`, never a sign that the page is gone.
 */
export type Failure = {

	/**
	 * What the failure says about the page: `missing` if the source answered that it no longer has it, `unavailable`
	 * if the page may still be there, as when the source reports an error, refuses or limits the request, or gives
	 * no answer at all.
	 */
	readonly outcome: "missing" | "unavailable"

	/**
	 * The status the source answered with; absent if the source gave no answer.
	 */
	readonly status?: number

	/**
	 * The reason phrase of the answer, or why there was none.
	 */
	readonly reason: string

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a failure reporter.
 *
 * Reads each unsuccessful response into the {@link Failure} it stands for, so that a pipe is told why a request
 * yielded no page instead of seeing nothing at all. The body of the response is released unread.
 *
 * A response standing in for a request the source never answered, because its address is malformed or the exchange
 * failed, is reported as `unavailable` with no status, whatever status stands in for the failure.
 *
 * @returns A task converting a feed of unsuccessful responses into a feed of failures, one per response
 */
export function failure(): Task<Response, Failure> {

	return map(async (response): Promise<Failure> => {

		await response.body?.cancel(); // fetched responses are handed over unread, and the next one waits on this body

		const answered = !ProxyError.test(response.headers.get("Proxy-Status") ?? "");

		return immutable({
			outcome: answered && Missing.has(response.status) ? "missing" : "unavailable",
			...(answered ? { status: response.status } : {}),
			reason: response.statusText
		});

	});

}
