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


import { bind, executor, service } from "@grafctory/gear";
import { describe, expect, it } from "vitest";
import { createWitness, type Reading } from "./witness.js";


describe("createWitness()", () => {

	const reading: Reading = { pipeline: "/units/test", id: "id", name: "name", key: "key" };

	it("ignores what it is told, unless an execution binds a witness of its own", async () => {

		expect(await executor()(async () => service(createWitness)(reading))).toBeUndefined();

	});

	it("yields to the witness an execution binds", async () => {

		const told: Reading[] = []; // filled by the bound witness as readings are shown

		await executor(bind(createWitness, () => reading => { told.push(reading); }))(async () =>
			service(createWitness)(reading)
		);

		expect(told).toEqual([reading]);

	});

});
