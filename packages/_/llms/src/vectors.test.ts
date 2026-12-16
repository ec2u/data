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

import { compress, cosine } from "@grafctory/llms/vectors";
import { describe, expect, it } from "vitest";
import { normalise } from "./vectors.js";


describe("normalise", () => {

	it("scales vectors to unit length", async () => {

		const normalised = normalise([3, 4]);

		expect(normalised[0]).toBeCloseTo(0.6);
		expect(normalised[1]).toBeCloseTo(0.8);

	});

	it("preserves direction", async () => {

		expect(cosine(normalise([2, -5, 7]), [2, -5, 7])).toBeCloseTo(0);

	});

	it("leaves unit vectors unchanged", async () => {

		expect(normalise([0, 1, 0])).toEqual([0, 1, 0]);

	});

	it("returns immutable vectors", async () => {

		expect(Object.isFrozen(normalise([3, 4]))).toBe(true);

	});

	it("produces components accepted by compress", async () => {

		expect(() => compress(normalise([120, -80, 45]))).not.toThrow();

	});

	it("rejects zero-norm vectors", async () => {

		expect(() => normalise([0, 0])).toThrow(RangeError);
		expect(() => normalise([])).toThrow(RangeError);

	});

	it("rejects non-finite components", async () => {

		expect(() => normalise([NaN, 0])).toThrow(RangeError);
		expect(() => normalise([0, Infinity])).toThrow(RangeError);

	});

});
