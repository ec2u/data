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

import { describe, expect, it } from "vitest";
import { bounded, constrain, type ShapeRestrictions, type ShapeType } from "./index.core.js";


describe("constrain()", () => {

	function member(types: readonly ShapeType[], flags: {
		managed?: boolean
		foreign?: boolean
		captive?: boolean
	} = {}) {
		return { types, managed: false, foreign: false, captive: false, ...flags };
	}

	function type(name: string, restrictions: ShapeRestrictions): ShapeType {
		return { name, href: undefined, kind: "string", restrictions };
	}

	it("spells out the languages localised text admits and the ones it must cover", async () => {
		expect(constrain({}, member([{
			...type("Dictionary", { languageIn: ["en", "it"], hasLanguage: ["en"], uniqueLang: true }),
			kind: "dictionary"
		}]))).toEqual([
			{ label: "languages", values: ["en", "it", "one value each"] },
			{ label: "required languages", values: ["en"] }
		]);
	});

	it("states a restriction once where all types agree on it", async () => {
		expect(constrain({}, member([
			type("string", { maxLength: 8 }),
			type("text", { maxLength: 8 })
		]))).toEqual([
			{ label: "characters", values: ["≤ 8"] }
		]);
	});

	it("prefixes a restriction by its type where types disagree on it", async () => {
		expect(constrain({}, member([
			type("string", { maxLength: 8 }),
			type("text", { maxLength: 100 })
		]))).toEqual([
			{ label: "characters", values: ["string: ≤ 8", "text: ≤ 100"] }
		]);
	});

	it("follows the restrictions of the types with the ones on the member itself", async () => {
		expect(constrain({}, member([type("string", { minLength: 1 })], {
			managed: true,
			foreign: true,
			captive: true
		}))).toEqual([
			{ label: "characters", values: ["≥ 1"] },
			{ label: "read-only", values: ["set by the server"] },
			{ label: "read-only", values: ["set by the linked resources"] },
			{ label: "lifecycle", values: ["bound"] }
		]);
	});

});

describe("bounded()", () => {

	it.each([
		[1, 1, "1"],
		[0, 1, "0‥1"],
		[0, undefined, "*"],
		[1, undefined, "1‥*"],
		[2, 5, "2‥5"]
	])("spells out %s to %s as %s", async (min, max, expected) => {
		expect(bounded(min, max)).toBe(expected);
	});

});
