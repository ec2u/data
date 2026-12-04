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

import { text } from "@grafctory/blue/string";
import { tidy } from "@grafctory/core/strings";
import { describe, expect, it } from "vitest";
import { apply } from "./strings.js";


describe("apply()", () => {

	it("maps every value of a language map, one or several per language", async () => {

		const upper = apply(value => value.toUpperCase());

		expect(upper({ en: "name", it: "nome" })).toEqual({ en: "NAME", it: "NOME" });
		expect(upper({ en: ["one", "two"] })).toEqual({ en: ["ONE", "TWO"] });

	});

	it("drops the values mapped to empty strings and the languages left with none", async () => {

		const vowels = apply(value => value.replace(/[^aeiou]/g, ""));

		expect(vowels({ en: "name", it: "ttt" })).toEqual({ en: "ae" });
		expect(vowels({ en: ["one", "xyz"], it: ["xyz"] })).toEqual({ en: ["oe"] });

	});

	it("maps an empty map to an empty map", async () => {
		expect(apply(value => value)({})).toEqual({});
	});

	describe("lifting tidy()", () => {

		const tidied = apply(tidy);

		it("folds every entry to a single evenly spaced line, leaving tidy ones as they are", async () => {
			expect(tidied({
				en: "Office for the transfer of research results\n(OTRI)",
				it: "INSTALLATIONS IN INDUSTRY &  BUILDINGS I",
				fr: " Charte de déontologie \nde l’Université\t",
				de: "Lehrstuhl für Physik"
			})).toEqual({
				en: "Office for the transfer of research results (OTRI)",
				it: "INSTALLATIONS IN INDUSTRY & BUILDINGS I",
				fr: "Charte de déontologie de l’Université",
				de: "Lehrstuhl für Physik"
			});
		});

		it("drops the entries and the labels left with no content", async () => {
			expect(tidied({ en: "Name", it: " \n " })).toEqual({ en: "Name" });
			expect(tidied({ en: ["Alt  Label", " \n ", "Other\nLabel"], it: [" "] })).toEqual({
				en: ["Alt Label", "Other Label"]
			});
		});

		it("yields entries the label shape admits", async () => {

			const pattern = new RegExp(text().pattern ?? expect.unreachable("text() states no pattern"));

			expect(tidied({ en: "a  b\nc d e ", it: ["\tf\r\ng "] })).toEqual({
				en: expect.stringMatching(pattern),
				it: [expect.stringMatching(pattern)]
			});

		});

	});

});
