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

/**
 * The output budget of a task whose answer grows with the text it is given.
 *
 * A task states its own limits once, as what it must be granted whatever the input (`reserve`), the share of the
 * input its answer runs to (`density`) and the most it is ever allowed to spend on one entry (`ceiling`). Link-heavy
 * markdown runs to about 1.6 characters a token, so a density estimated at 3 or more characters a token is too tight.
 *
 * Reasoning is the part that does not scale with the input, and no reserve is worth sizing on it: the same page
 * extracted under two seeds has been seen to reason for 981 tokens and for 15,724, while returning the same answer
 * both times. A reserve covering the worst regime would raise the cap of every short entry to pay for the rare bad
 * one, so the reserve covers the frame of the answer alone and a regime that will not fit is cut off, asked for again
 * under a fresh seed, and answered from a regime that fits.
 */
export type Limits = {

	/**
	 * The output tokens granted whatever the input, covering the frame of the answer and the reasoning leading to it.
	 */
	readonly reserve: number

	/**
	 * The output tokens granted for each character of input.
	 */
	readonly density: number

	/**
	 * The most output tokens a single call may be granted, whatever its input.
	 */
	readonly ceiling: number

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Computes the output cap of a model call from the text it is given.
 *
 * Sizing the cap on the input is what keeps a long entry from being cut off on every run while a short one still
 * fails fast on a degenerate repetition loop: a cap that fits the usual entry truncates the longest, and one sized
 * for the longest lets a short entry loop for thousands of tokens. The `ceiling` bounds what a runaway can spend on
 * the longest entry a source serves.
 *
 * @param limits The limits of the task issuing the call
 * @param texts The texts handed to the call, those it states nothing for included
 *
 * @returns The output cap granted to a call given `texts`, never below the reserve of `limits` nor above its ceiling
 *
 * @throws {@link !RangeError RangeError} If the ceiling of `limits` falls below its reserve, leaving no budget a call
 * could be granted
 */
export function budget({ reserve, density, ceiling }: Limits, texts: readonly (undefined | string)[]): number {

	if ( ceiling < reserve ) {

		throw new RangeError(`invalid ceiling <${ceiling}> below reserve <${reserve}>`);

	} else {

		const chars = texts.reduce((total, text) => total+(text?.length ?? 0), 0);

		return Math.min(ceiling, reserve+Math.ceil(density*chars));

	}

}
