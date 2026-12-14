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
import type { Stored } from "./records.js";


/**
 * The most days a page waits before content is extracted from it again.
 */
const Limit = 30;


/**
 * What a reading of a page calls for, given its record.
 *
 * - `new`: the page was never read, so its content is extracted
 * - `current`: the page reads as it did when its content was last extracted, so nothing is extracted
 * - `retry`: the page reads the same, but its last extraction failed long enough ago to be tried again
 * - `changed`: the page reads differently, and may be extracted again by now
 * - `waiting`: the page is to be left alone for now, as its extraction keeps failing or it keeps changing
 */
export type Verdict = "new" | "current" | "retry" | "changed" | "waiting";

/**
 * What a reading admitted to extraction carries over from its record to the record of the attempt.
 */
export type Standing = {

	/**
	 * The number of extractions in a row finding the page changed, the one admitted included.
	 */
	readonly changes: number

	/**
	 * The number of extractions in a row that yielded nothing, before the one admitted.
	 */
	readonly failures: number

	/**
	 * The day content was last extracted successfully; absent if it never was.
	 */
	readonly crawled?: string

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Judges a reading of a page against its record.
 *
 * @param stored What the record of the page states, if it has one
 * @param key The key of the page as read now
 * @param today The day of the run, as an ISO date
 *
 * @returns What the reading calls for
 */
export function assess(stored: Optional<Stored>, key: string, today: string): Verdict {

	if ( stored?.digest === undefined ) {

		return "new";

	} else if ( stored.fetched !== undefined && stored.fetched !== stored.crawled ) { // the last extraction failed

		return days(stored.fetched, today) < pause(stored.failures ?? 1) ? "waiting"
			: stored.digest === key ? "retry"
				: "changed";

	} else if ( stored.digest === key ) {

		return "current";

	} else {

		return stored.fetched === undefined || days(stored.fetched, today) >= delay((stored.changes ?? 0)+1) ? "changed"
			: "waiting";

	}

}

/**
 * Counts the extractions in a row finding a page changed, once a reading is admitted to extraction.
 *
 * @param verdict What the reading calls for
 * @param stored What the record of the page states, if it has one
 *
 * @returns One more than the count recorded for a changed page, the count recorded for a page tried again, and zero
 * otherwise
 */
export function streak(verdict: Verdict, stored: Optional<Stored>): number {
	return verdict === "changed" ? (stored?.changes ?? 0)+1 : verdict === "retry" ? stored?.changes ?? 0 : 0;
}

/**
 * Computes the days a page waits before it is extracted again on a change.
 *
 * @param changes The number of extractions in a row finding the page changed, the one being decided included
 *
 * @returns No days for the first two changes; then 1, 2, 4 … up to 30
 */
export function delay(changes: number): number {
	return changes <= 2 ? 0 : Math.min(2**(changes-3), Limit);
}

/**
 * Computes the days a page waits before it is extracted again after an extraction that yielded nothing.
 *
 * @param failures The number of extractions in a row that yielded nothing
 *
 * @returns 1, 2, 4 … up to 30 days, so a passing failure clears on the next run and a lasting one is tried ever
 * more rarely
 */
export function pause(failures: number): number {
	return Math.min(2**(Math.max(failures, 1)-1), Limit);
}

/**
 * States what a reading admitted to extraction carries over from its record.
 *
 * @param verdict What the reading calls for
 * @param stored What the record of the page states, if it has one
 *
 * @returns The {@link streak | count of changes in a row} the reading brings, along with the count of failures in a row
 * and the day of the last success the record states
 */
export function standing(verdict: Verdict, stored: Optional<Stored>): Standing {
	return {
		changes: streak(verdict, stored),
		failures: stored?.failures ?? 0,
		...(stored?.crawled === undefined ? {} : { crawled: stored.crawled })
	};
}

/**
 * States what the record of a page holds once an extraction was attempted on it.
 *
 * @param standing What the reading admitted to extraction carried over from the record
 * @param succeeded Whether the extraction yielded what was expected of it
 * @param today The day of the run, as an ISO date
 *
 * @returns The record of an attempt made today: a success clears the count of failures, while a failure adds to it and
 * keeps the day of the last success, so the page waits before it is extracted again
 */
export function attempted({ changes, failures, crawled }: Standing, succeeded: boolean, today: string): Stored {
	return { changes, fetched: today, crawled: succeeded ? today : crawled, failures: succeeded ? 0 : failures+1 };
}


function days(from: string, to: string): number {
	return Math.round((Date.parse(to)-Date.parse(from))/(24*60*60*1000));
}
