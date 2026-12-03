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
import type { Stored } from "./index.core.js";


/**
 * The most days an entry waits before it is completed again.
 */
const Limit = 30;


/**
 * What a reading of an entry calls for, given its record.
 *
 * - `new`: the entry was never read, so it is completed
 * - `current`: the entry reads as it did when it was last completed, so nothing is completed
 * - `retry`: the entry reads the same, but its last completion failed long enough ago to be tried again
 * - `changed`: the entry reads differently, and may be completed again by now
 * - `waiting`: the entry is to be left alone for now, as its completion keeps failing or it keeps changing
 */
export type Verdict = "new" | "current" | "retry" | "changed" | "waiting";

/**
 * What a reading admitted to completion carries over from its record to the record of the attempt.
 */
export type Standing = {

	/**
	 * The number of completions in a row finding the entry changed, the one admitted included.
	 */
	readonly changes: number

	/**
	 * The number of completions in a row that yielded nothing, before the one admitted.
	 */
	readonly failures: number

	/**
	 * The day the entry was last completed successfully; absent if it never was.
	 */
	readonly succeeded?: string

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Judges a reading of an entry against its record.
 *
 * @param stored What the record of the entry states, if it has one
 * @param key The key of the entry as read now
 * @param today The day of the run, as an ISO date
 *
 * @returns What the reading calls for
 */
export function assess(stored: Optional<Stored>, key: string, today: string): Verdict {

	if ( stored?.digest === undefined ) {

		return "new";

	} else if ( stored.tried !== undefined && stored.tried !== stored.succeeded ) { // the last completion failed

		return days(stored.tried, today) < pause(stored.failures ?? 1) ? "waiting"
			: stored.digest === key ? "retry"
				: "changed";

	} else if ( stored.digest === key ) {

		return "current";

	} else {

		return stored.tried === undefined || days(stored.tried, today) >= delay((stored.changes ?? 0)+1) ? "changed"
			: "waiting";

	}

}

/**
 * Counts the completions in a row finding an entry changed, once a reading is admitted to completion.
 *
 * @param verdict What the reading calls for
 * @param stored What the record of the entry states, if it has one
 *
 * @returns One more than the count recorded for a changed entry, the count recorded for an entry tried again, and zero
 * otherwise
 */
export function streak(verdict: Verdict, stored: Optional<Stored>): number {
	return verdict === "changed" ? (stored?.changes ?? 0)+1 : verdict === "retry" ? stored?.changes ?? 0 : 0;
}

/**
 * Computes the days an entry waits before it is completed again on a change.
 *
 * @param changes The number of completions in a row finding the entry changed, the one being decided included
 *
 * @returns No days for the first two changes; then 1, 2, 4 … up to 30
 */
export function delay(changes: number): number {
	return changes <= 2 ? 0 : Math.min(2**(changes-3), Limit);
}

/**
 * Computes the days an entry waits before it is completed again after a completion that yielded nothing.
 *
 * @param failures The number of completions in a row that yielded nothing
 *
 * @returns 1, 2, 4 … up to 30 days, so a passing failure clears on the next run and a lasting one is tried ever
 * more rarely
 */
export function pause(failures: number): number {
	return Math.min(2**(Math.max(failures, 1)-1), Limit);
}

/**
 * States what a reading admitted to completion carries over from its record.
 *
 * @param verdict What the reading calls for
 * @param stored What the record of the entry states, if it has one
 *
 * @returns The {@link streak | count of changes in a row} the reading brings, along with the count of failures in a row
 * and the day of the last success the record states
 */
export function standing(verdict: Verdict, stored: Optional<Stored>): Standing {
	return {
		changes: streak(verdict, stored),
		failures: stored?.failures ?? 0,
		...(stored?.succeeded === undefined ? {} : { succeeded: stored.succeeded })
	};
}

/**
 * States what the record of an entry holds once a completion was attempted on it.
 *
 * @param standing What the reading admitted to completion carried over from the record
 * @param succeeded Whether the completion yielded what was expected of it
 * @param today The day of the run, as an ISO date
 *
 * @returns The record of an attempt made today: a success clears the count of failures, while a failure adds to it and
 * keeps the day of the last success, so the entry waits before it is completed again
 */
export function attempted({ changes, failures, succeeded: last }: Standing, succeeded: boolean, today: string): Stored {
	return { changes, tried: today, succeeded: succeeded ? today : last, failures: succeeded ? 0 : failures+1 };
}


function days(from: string, to: string): number {
	return Math.round((Date.parse(to)-Date.parse(from))/(24*60*60*1000));
}
