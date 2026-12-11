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

import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { describe, expect, it } from "vitest";
import { allowance } from "./allowance.js";
import { schedule } from "./jobs.js";


/**
 * Runs a pipe offering 25 changed entries of a source the store holds 100 of, resolving to how many it extracted.
 */
async function extracted(query: Readonly<Record<string, unknown>>): Promise<unknown> {

	const entered: number[] = []; // the counts recorded, in order, as a store would receive them

	return schedule(query, async () => (await pipe(
		(items(Array.from({ length: 25 }, (_, index) => `https://example.com/${index}`)))
		(allowance({
			source: "source",
			stored: 100,
			ledger: { spent: async () => entered.at(-1) ?? 0, spend: async count => { entered.push(count); } }
		}).admit(entry => ({ entry, current: "key" })))
		(toArray())
	)).length);

}


describe("schedule()", () => {

	it("runs a pipe under its allowances on a plain call, as the scheduler makes it", async () => {
		expect(await extracted({})).toBe(10);
	});

	it("lifts the allowances for the run of a call asking for it", async () => {
		expect(await extracted({ allowance: "lifted" })).toBe(25);
	});

	it("keeps the allowances on a call stating anything else", async () => {
		expect(await extracted({ allowance: "" })).toBe(10);
		expect(await extracted({ allowance: "true" })).toBe(10);
		expect(await extracted({ allowance: ["lifted", "kept"] })).toBe(10);
		expect(await extracted({ limit: "lifted" })).toBe(10);
	});

});
