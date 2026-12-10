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
 * The most lines of each group a reported difference states.
 */
const Lines = 20;

/**
 * The most characters of a line a reported difference states.
 */
const Width = 200;



////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Describes how two readings of a text differ.
 *
 * @param before The earlier reading
 * @param after The later reading
 *
 * A line a reading repeats counts once for each time it is stated, so readings stating the same lines a different
 * number of times, or in a different order, differ like any others: the difference is empty only if they are equal.
 *
 * @returns The lines found in one reading only, the earlier ones marked `-` and the later ones `+`, followed by the
 * lines both readings state at different places, marked `~` in their later order; each group is cut to its first
 * lines and each line to its first characters
 */
export function difference(before: string, after: string): string {

	const earlier = before.split("\n");
	const later = after.split("\n");

	const dropped = surplus(earlier, later);
	const added = surplus(later, earlier);

	const kept = earlier.filter((_, index) => !dropped.has(index));
	const held = later.filter((_, index) => !added.has(index));

	return [
		...stated("-", earlier.filter((_, index) => dropped.has(index))),
		...stated("+", later.filter((_, index) => added.has(index))),
		...stated("~", held.filter((line, index) => line !== kept[index]))
	].join("\n");


	/**
	 * Finds where `lines` states a line more times than `others` does, taking the last occurrences as those in excess.
	 */
	function surplus(lines: readonly string[], others: readonly string[]): ReadonlySet<number> {

		const matches = places(others);

		return new Set([...places(lines)].flatMap(([line, indexes]) => indexes.slice(matches.get(line)?.length ?? 0)));

	}

	function places(lines: readonly string[]): ReadonlyMap<string, readonly number[]> {
		return lines.reduce(
			(places, line, index) => places.set(line, [...places.get(line) ?? [], index]),
			new Map<string, readonly number[]>() // filled by the reduction alone
		);
	}

	function stated(mark: string, lines: readonly string[]): readonly string[] {
		return [
			...lines.slice(0, Lines).map(line => `${mark} ${line.slice(0, Width)}`),
			...(lines.length > Lines ? [`${mark} … ${lines.length-Lines} more`] : [])
		];
	}

}
