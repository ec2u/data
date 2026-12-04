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
 * String transformations, lifted to the language maps holding localised text.
 *
 * @module
 */

import { isString } from "@grafctory/core";


/**
 * Maps the values of a language map, one or several per language, to a map of the same form.
 */
export type Mapper = {

	(map: { readonly [tag: string]: string }): { readonly [tag: string]: string }

	(map: { readonly [tag: string]: readonly string[] }): { readonly [tag: string]: readonly string[] }

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Lifts a string mapper to language maps.
 *
 * Strings mapped to empty strings are dropped, along with any language left with none, so no empty text is returned.
 *
 * @param mapper The mapper applied to every string of a map
 *
 * @returns A mapper applying `mapper` to every string of a language map
 */
export function apply(mapper: (value: string) => string): Mapper {

	function mapped(map: { readonly [tag: string]: string }): { readonly [tag: string]: string };
	function mapped(map: { readonly [tag: string]: readonly string[] }): { readonly [tag: string]: readonly string[] };
	function mapped(
		map: { readonly [tag: string]: string | readonly string[] }
	): { readonly [tag: string]: string | readonly string[] } {
		return Object.fromEntries(Object.entries(map)
			.map(([tag, value]) => [tag, isString(value)
				? mapper(value)
				: value.map(item => mapper(item)).filter(item => item)
			])
			.filter(([, value]) => value.length > 0)
		);
	}

	return mapped;

}
