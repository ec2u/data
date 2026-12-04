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
 * Time and duration utilities.
 *
 * @remarks
 *
 * For complex calendrical calculations (timezone handling, calendar systems, DST-aware arithmetic), consider the
 * Temporal API, standardised in ES2026 and available natively on Node 26+, Chrome and Edge 144+ and Firefox 139+.
 * Safari gains it only from 27.3, and this workspace declares a Node 22 floor, so client and server code alike must
 * still reach it through a polyfill, to be dropped once every engine in use carries the API itself:
 *
 * - **temporal-polyfill**: near-complete spec compliance in a smaller download, with no BigInt dependency
 *   ```bash
 *   npm i temporal-polyfill
 *   ```
 *
 * - **@js-temporal/polyfill**: strict spec compliance, maintained by the TC39 proposal champions
 *   ```bash
 *   npm i @js-temporal/polyfill
 *   ```
 *
 * The Temporal API provides:
 * - Multiple calendar systems (Hebrew, Chinese, Japanese, etc.)
 * - Full IANA timezone database support with automatic DST handling
 * - Calendar-aware date arithmetic via `Temporal.Duration`
 * - Type-safe operations comparable to Java's java.time
 *
 * @see [MDN Temporal API][mdn-temporal]
 *
 * [mdn-temporal]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal
 *
 * @module
 */

const DurationTime = [
	String.raw`T(?!$)`, // the designator is dropped unless a field follows it
	String.raw`(?:(?<hours>\d+)H)?`,
	String.raw`(?:(?<minutes>\d+)M)?`,
	String.raw`(?:(?<seconds>\d+(?:\.\d+)?)S)?`
].join("");

const DurationPattern = new RegExp([
	String.raw`^(?<negative>-)?`,
	String.raw`P(?!$)`, // the designator is dropped unless a field follows it
	String.raw`(?:(?<years>\d+)Y)?`,
	String.raw`(?:(?<months>\d+)M)?`,
	String.raw`(?:(?<days>\d+)D)?`,
	String.raw`(?:${DurationTime})?`,
	String.raw`$`
].join(""), "u");


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A second, in milliseconds.
 */
export const second = 1000;

/**
 * A minute, in milliseconds.
 */
export const minute = 60*second;

/**
 * An hour, in milliseconds.
 */
export const hour = 60*minute;

/**
 * A day, in milliseconds.
 */
export const day = 24*hour;

/**
 * A week, in milliseconds.
 */
export const week = 7*day;

/**
 * A month, in milliseconds, approximated as 30 days.
 */
export const month = 30*day;

/**
 * A year, in milliseconds, approximated as 365 days.
 */
export const year = 365*day;


/**
 * Time unit constants.
 *
 * Gathers the time units as a single immutable object, for composing readable time spans by multiplication where a
 * qualified name is preferable to a bare one, either because the unit reads better next to the value it scales or
 * because a bare `hour` or `day` would clash with a local name.
 *
 * @example
 *
 * ```typescript
 * const timeout = 5*duration.second;
 * const cacheExpiry = 30*duration.day;
 * const refreshInterval = 2*duration.hour;
 * ```
 */
export const duration = { // !!! review // !!! review const case

	second,
	minute,
	hour,
	day,
	week,
	month,
	year

} as const;


// in seconds, the unit XSD counts the time part of a duration in

const Minute = minute/second;
const Hour = hour/second;
const Day = day/second;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A point in time.
 *
 * An absolute timestamp, counted in milliseconds elapsed since the Unix epoch as `Date.now()` counts them, carrying
 * neither timezone nor calendar information: two instants compare and subtract as the plain numbers they are.
 *
 * @see {@link https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/now MDN Date.now}
 */
export type Instant = number

/**
 * A length of time.
 *
 * A time span counted as a plain number of milliseconds, typically as a multiple of the {@link duration} constants; as
 * such, it doesn't account for calendar effects like leap years or daylight saving shifts.
 */
export type Duration = number


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function getDate() {
	return new Date().toISOString().slice(0, 10);
}

/**
 * Reads an amount of hours as an ISO 8601 duration, rounded to the hour.
 *
 * A fraction of an hour states a span no more exactly than the whole hours around it, while setting the value apart
 * from the same span written whole elsewhere. The amount is rounded for that reason, and a positive one states at
 * least one hour, so that a span shorter than half an hour is never stated as no time at all.
 *
 * @param amount The amount of hours
 *
 * @returns The duration, stating `amount` as a whole number of hours
 */
export function hours(amount: number): string {
	return `PT${amount > 0 ? Math.max(1, Math.round(amount)) : 0}H`;
}

/**
 * States an ISO 8601 duration in a single form, so that equal spans read alike.
 *
 * The same span may be written in whatever units its author pleases, so values compared, counted or indexed as text
 * split one span across as many entries as the forms written for them. Restating each value in one form as it is
 * stored leaves a single entry per span, whichever units the sources it came from chose for it.
 *
 * The `canonical` form carries every amount into the largest unit that holds it, spending as many units as that takes,
 * as the XSD canonical mapping prescribes: eighteen months are stated as `P1Y6M` and 1380 hours as `P57DT12H`. The
 * `minimal` form spends as few units as state the span exactly: the same two spans are stated as `P18M` and `PT1380H`,
 * while a span no single unit states exactly keeps the units it needs, as `PT187H30M` does in place of `P7DT19H30M`.
 *
 * Months and days are left on either side of the divide XSD draws between them, as no amount of days states a month:
 * `P30D` is never restated as `P1M`, whichever form is asked for. A span of no time at all is stated as `PT0S`.
 *
 * @param duration The ISO 8601 duration to state
 *
 * @param options The options governing how `duration` is stated
 * @param options.form The form to state `duration` in; defaults to `canonical`
 *
 * @returns `duration` stated in the requested form
 *
 * @throws {@link !RangeError RangeError} If `duration` is not an ISO 8601 duration
 *
 * @see {@link https://www.w3.org/TR/xmlschema11-2/#f-durationCanMap XSD 1.1 Part 2: Datatypes § E.2 durationCanonicalMap}
 */
export function normalize(duration: string, {

	form = "canonical"

}: {

	readonly form?: "canonical" | "minimal"

} = {}): string {

	const { negative, months, seconds, clocked } = decode(duration);

	const sign = negative ? "-" : "";
	const span = form === "minimal" ? minimal(months, seconds, clocked) : canonical(months, seconds);

	return `${sign}P${span === "" ? "T0S" : span}`;

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Reads an ISO 8601 duration as the months and the seconds it spans, the two amounts XSD states a duration by.
 */
function decode(duration: string): {
	readonly negative: boolean
	readonly months: number
	readonly seconds: number
	readonly clocked: boolean
} {

	const groups = DurationPattern.exec(duration)?.groups;

	if ( groups === undefined ) {

		throw new RangeError(`malformed duration <${duration}>`);

	} else {

		const amount = (value: undefined | string) => value === undefined ? 0 : Number(value);

		return {
			negative: groups.negative !== undefined,
			months: 12*amount(groups.years)+amount(groups.months),
			seconds: Day*amount(groups.days)+Hour*amount(groups.hours)+Minute*amount(groups.minutes)
				+amount(groups.seconds),
			clocked: [groups.hours, groups.minutes, groups.seconds].some(unit => unit !== undefined)
		};

	}

}

/**
 * States an amount under its designator, leaving out a unit the span doesn't reach.
 */
function stated(amount: number, designator: string): string {
	return amount === 0 ? "" : `${amount}${designator}`;
}

/**
 * States the time part of a duration, from an amount of seconds and the hours already counted out of it.
 *
 * The hours are stated as they are given, so that the caller decides whether days are spent on them.
 */
function clock(hours: number, seconds: number): string {

	const time = stated(hours, "H")
		+stated(Math.floor(seconds%Hour/Minute), "M")
		+stated(Math.round((seconds%Minute)*1e6)/1e6, "S");

	return time === "" ? "" : `T${time}`;

}

/**
 * States months and seconds as the XSD canonical mapping prescribes, carrying each into the largest unit holding it.
 */
function canonical(months: number, seconds: number): string {

	const date = stated(Math.floor(months/12), "Y")+stated(months%12, "M")+stated(Math.floor(seconds/Day), "D");
	const time = clock(Math.floor(seconds%Day/Hour), seconds);

	return date+time;

}

/**
 * States months and seconds in as few units as state them exactly, within the family they were written in.
 *
 * Years and months carry into one another, as twelve months are a year and say the same thing. Days and hours do not,
 * though a day is exactly twenty-four hours: elapsed time is written in days and spent effort in hours, and 360 hours
 * of effort restated as 15 days would claim a span of a fortnight in place of a term's work.
 */
function minimal(months: number, seconds: number, clocked: boolean): string {

	const date = months === 0 ? ""
		: months%12 === 0 ? `${months/12}Y`
			: `${months}M`;

	const time = seconds === 0 ? ""
		: clocked ? clock(Math.floor(seconds/Hour), seconds)
			: `${seconds/Day}D`;

	return date+time;

}
