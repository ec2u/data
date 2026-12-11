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

import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { map } from "@grafctory/flow/tasks";
import { describe, expect, it } from "vitest";
import { within } from "./within.js";


describe("within()", () => {

	it("should emit what the task yields while the signal is not aborted", async () => {

		const values = await items([1, 2, 3])
			(within(new AbortController().signal, map((value: number) => value*10)))
			(toArray());

		expect(values).toEqual([10, 20, 30]);

	});

	it("should end at once if the signal is aborted while the task is processing an item", async () => {

		const values = await items([1, 2, 3])
			(within(AbortSignal.timeout(50), map(async (value: number) => value < 3
				? value*10
				: new Promise<number>(() => {})
			)))
			(toArray());

		expect(values).toEqual([10, 20]);

	});

	it("should empty the feed without running the task if the signal is already aborted", async () => {

		const calls = { count: 0 };

		const values = await items([1, 2, 3])
			(within(AbortSignal.abort(), map((value: number) => { calls.count++; return value; })))
			(toArray());

		expect(values).toEqual([]);
		expect(calls.count).toBe(0);

	});

});
