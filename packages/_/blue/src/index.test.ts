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

import { optional, required, resource } from "@grafctory/blue/resource";
import { string } from "@grafctory/blue/string";
import { describe, expect, it } from "vitest";
import { model } from "./index.js";


describe("model()", () => {

	it("should name every property of the shape", async () => {

		const shape = resource({
			label: required(string),
			comment: optional(string)
		});

		expect(model(shape)).toEqual({ label: {}, comment: {} });

	});

	it("should name the properties of a deferred shape", async () => {

		const shape = () => resource({ label: required(string) });

		expect(model(shape)).toEqual({ label: {} });

	});

});
