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

import { linz } from "@ec2u/data-shared/index.core.js";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { bind, executor } from "@grafctory/gear";
import { createFetch } from "@grafctory/http";
import { describe, expect, it } from "vitest";
import type { Draft } from "../sinks/sync.js";
import { csv } from "./csv.js";


describe("csv()", () => {

	describe("stated type", () => {

		/**
		 * Reads the drafts listed by a sheet holding `rows` under `header`, as served for Linz.
		 */
		async function reading(
			header: readonly string[],
			...rows: readonly (readonly string[])[]
		): Promise<readonly Draft[]> {

			const sheet = [header, ...rows].map(row => row.map(cell => `"${cell}"`).join(",")).join("\n");

			return executor(bind(createFetch, () => async () => new Response(sheet, {
				headers: { "Content-Type": "text/csv" }
			})))(() => pipe(
				(items(["https://example.com/units.csv"]))
				(csv(linz))
				(toArray())
			));

		}


		it("states the type column pair in English and in the local language", async () => {

			const [draft] = await reading(
				["Name (English)", "Type (English)", "Type (Local)"],
				["Centre for Ethics", "Research Centre", "Wissenschaftliches Zentrum"]
			);

			expect(draft?.type).toEqual({ en: "Research Centre", de: "Wissenschaftliches Zentrum" });

		});

		it("states a bare type column in English, as sheets not yet split state it", async () => {

			const [draft] = await reading(
				["Name (English)", "Type"],
				["Centre for Ethics", "Research Centre"]
			);

			expect(draft?.type).toEqual({ en: "Research Centre" });

		});

		it("prefers the English type column over a bare one", async () => {

			const [draft] = await reading(
				["Name (English)", "Type", "Type (English)", "Type (Local)"],
				["Centre for Ethics", "Centre", "Research Centre", "Wissenschaftliches Zentrum"]
			);

			expect(draft?.type).toEqual({ en: "Research Centre", de: "Wissenschaftliches Zentrum" });

		});

		it("states the local type alone where the sheet states no English one", async () => {

			const [draft] = await reading(
				["Name (English)", "Type (English)", "Type (Local)"],
				["Centre for Ethics", "", "Wissenschaftliches Zentrum"]
			);

			expect(draft?.type).toEqual({ de: "Wissenschaftliches Zentrum" });

		});

		it("states no type where the sheet states none", async () => {

			const [plain] = await reading(
				["Name (English)"],
				["Centre for Ethics"]
			);

			const [blank] = await reading(
				["Name (English)", "Type (English)", "Type (Local)"],
				["Centre for Ethics", "", ""]
			);

			expect(plain?.type).toBeUndefined();
			expect(blank?.type).toBeUndefined();

		});

	});

});
