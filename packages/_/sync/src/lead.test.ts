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
import { fragment, outcome } from "./lead.core.js";


describe("fragment", () => {

	it("passes a lead with no content", async () => {
		expect(fragment({})).toBeUndefined();
	});

	it("passes content serialising an object", async () => {
		expect(fragment({ content: `{ "label": { "en": "Faculty of Law" } }` })).toBeUndefined();
	});

	it("passes content serialising an empty object", async () => {
		expect(fragment({ content: "{}" })).toBeUndefined();
	});

	it("fails malformed content", async () => {
		expect(fragment({ content: `{ "label": ` })).toEqual(["content not serialising a JSON object"]);
	});

	it("fails content serialising an array", async () => {
		expect(fragment({ content: "[]" })).toEqual(["content not serialising a JSON object"]);
	});

	it("fails content serialising a scalar", async () => {
		expect(fragment({ content: `"Faculty of Law"` })).toEqual(["content not serialising a JSON object"]);
	});

	it("fails content serialising null", async () => {
		expect(fragment({ content: "null" })).toEqual(["content not serialising a JSON object"]);
	});

});

describe("outcome", () => {

	it("passes a running scan", async () => {
		expect(outcome({ started: "2026-12-01T10:00:00.000Z" })).toBeUndefined();
	});

	it("passes an ended scan", async () => {
		expect(outcome({ status: "success", elapsed: "PT12.345S" })).toBeUndefined();
	});

	it("fails a status with no elapsed time", async () => {
		expect(outcome({ status: "failure" })).toEqual(["status disagreeing with the elapsed time"]);
	});

	it("fails an elapsed time with no status", async () => {
		expect(outcome({ elapsed: "PT12.345S" })).toEqual(["status disagreeing with the elapsed time"]);
	});

});
