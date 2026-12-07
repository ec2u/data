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
 * The most lines of each side a reported difference states.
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
 * @returns The lines found in one reading only, the earlier ones marked `-` and the later ones `+`, each side cut to
 * its first lines and each line to its first characters
 */
export function difference(before: string, after: string): string {

	const earlier = before.split("\n");
	const later = after.split("\n");

	return [
		...side("-", earlier, new Set(later)),
		...side("+", later, new Set(earlier))
	].join("\n");


	function side(mark: string, lines: readonly string[], others: ReadonlySet<string>): readonly string[] {

		const own = lines.filter(line => !others.has(line));

		return [
			...own.slice(0, Lines).map(line => `${mark} ${line.slice(0, Width)}`),
			...(own.length > Lines ? [`${mark} … ${own.length-Lines} more`] : [])
		];

	}

}
