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

import { describe, expect, it } from "vitest";
import { content, outcome, timeline } from "./pages.core.js";


const earlier = "2026-12-01T10:00:00.000Z";
const later = "2026-12-02T10:00:00.000Z";


describe("timeline", () => {

	it("passes a page never checked", async () => {
		expect(timeline({})).toBeUndefined();
	});

	it("passes times following one another", async () => {
		expect(timeline({ checked: later, fetched: earlier, changed: earlier })).toBeUndefined();
	});

	it("passes times falling at the same moment", async () => {
		expect(timeline({ checked: later, fetched: later, changed: later })).toBeUndefined();
	});

	it("rejects a fetch with no check", async () => {
		expect(timeline({ fetched: earlier })).toEqual(["fetched after the latest check"]);
	});

	it("rejects a fetch after the latest check", async () => {
		expect(timeline({ checked: earlier, fetched: later })).toEqual(["fetched after the latest check"]);
	});

	it("rejects a change with no fetch", async () => {
		expect(timeline({ checked: later, changed: earlier })).toEqual(["changed after the latest fetch"]);
	});

	it("rejects a change after the latest fetch", async () => {
		expect(timeline({ checked: later, fetched: earlier, changed: later }))
			.toEqual(["changed after the latest fetch"]);
	});

});

describe("outcome", () => {

	it("passes a successful check that is the latest fetch", async () => {
		expect(outcome({ status: 200, checked: later, fetched: later })).toBeUndefined();
	});

	it("passes a failed check following an earlier fetch", async () => {
		expect(outcome({ status: 404, checked: later, fetched: earlier })).toBeUndefined();
	});

	it("passes a failed check with no fetch", async () => {
		expect(outcome({ status: 503, checked: later })).toBeUndefined();
	});

	it("passes a network error stating its cause", async () => {
		expect(outcome({ status: 0, error: "dns_timeout", checked: later })).toBeUndefined();
	});

	it("passes a server error stating a proxy cause", async () => {
		expect(outcome({ status: 502, error: "connection_refused", checked: later })).toBeUndefined();
	});

	it("rejects a status with no check", async () => {
		expect(outcome({ status: 404 })).toEqual(["status stated with no check"]);
	});

	it("rejects a successful status other than the latest fetch", async () => {
		expect(outcome({ status: 200, checked: later, fetched: earlier }))
			.toEqual(["status disagreeing with the latest fetch"]);
	});

	it("rejects a failed status recorded as the latest fetch", async () => {
		expect(outcome({ status: 500, checked: later, fetched: later }))
			.toEqual(["status disagreeing with the latest fetch"]);
	});

	it("rejects an error on a successful status", async () => {
		expect(outcome({ status: 200, error: "dns_timeout", checked: later, fetched: later }))
			.toEqual(["error stated on a successful status"]);
	});

	it("rejects a network error with no cause", async () => {
		expect(outcome({ status: 0, checked: later })).toEqual(["network error stated with no cause"]);
	});

});

describe("content", () => {

	const kept = { source: "<p>page</p>", content: "page", digest: "0f" };

	it("passes a page never fetched with no content", async () => {
		expect(content({ checked: later })).toBeUndefined();
	});

	it("passes a fetched page with its whole content", async () => {
		expect(content({ fetched: later, ...kept })).toBeUndefined();
	});

	it("rejects content stated in part", async () => {
		expect(content({ fetched: later, source: kept.source, content: kept.content }))
			.toEqual(["content stated in part"]);
	});

	it("rejects content with no fetch", async () => {
		expect(content(kept)).toEqual(["content disagreeing with the latest fetch"]);
	});

	it("rejects a fetch with no content", async () => {
		expect(content({ fetched: later })).toEqual(["content disagreeing with the latest fetch"]);
	});

});
