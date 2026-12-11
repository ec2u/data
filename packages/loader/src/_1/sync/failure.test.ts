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
import { type Failure, failure } from "./failure.js";


async function report(response: Response): Promise<Failure> {

	const [reported] = await pipe(
		(items([response]))
		(failure())
		(toArray())
	);

	return reported ?? expect.unreachable("reported no failure");

}

function answer(status: number, statusText: string): Response {
	return new Response("<html><body>Sorry</body></html>", { status, statusText });
}

/**
 * Creates the response a fetch client states in place of an answer the source never gave.
 */
function unanswered(status: number, error: string, reason: string): Response {
	return new Response(null, {
		status,
		statusText: reason,
		headers: { "Proxy-Status": `client; error=${error}; details="${reason}"` }
	});
}


describe("failure()", () => {

	describe("answers", () => {

		it("reports a page the source no longer has as missing, with the status of the answer", async () => {

			expect(await report(answer(404, "Not Found")))
				.toEqual({ outcome: "missing", status: 404, reason: "Not Found" });

			expect(await report(answer(410, "Gone")))
				.toEqual({ outcome: "missing", status: 410, reason: "Gone" });

		});

		it("reports a server error as unavailable, with the status of the answer", async () => {

			expect(await report(answer(500, "Internal Server Error")))
				.toEqual({ outcome: "unavailable", status: 500, reason: "Internal Server Error" });

		});

		it("reports a refused or rate-limited request as unavailable, never as missing", async () => {

			expect(await report(answer(403, "Forbidden")))
				.toEqual({ outcome: "unavailable", status: 403, reason: "Forbidden" });

			expect(await report(answer(429, "Too Many Requests")))
				.toEqual({ outcome: "unavailable", status: 429, reason: "Too Many Requests" });

		});

		it("reads an answer relayed by a proxy stating no error as the answer of the source", async () => {

			expect(await report(new Response(null, {
				status: 404,
				statusText: "Not Found",
				headers: { "Proxy-Status": "cdn.example.com; received-status=404" }
			}))).toEqual({ outcome: "missing", status: 404, reason: "Not Found" });

		});

		it("releases the body of the answer, which is never content", async () => {

			const response = answer(404, "Not Found");

			await report(response);

			expect(response.bodyUsed).toBe(true);

		});

	});

	describe("requests left unanswered", () => {

		it("reports the reason and no status, as the source stated none", async () => {

			expect(await report(unanswered(504, "connection_timeout", "fetch failed: ETIMEDOUT")))
				.toEqual({ outcome: "unavailable", reason: "fetch failed: ETIMEDOUT" });

		});

		it("never reports a page as missing, whatever status stands in for the failure", async () => {

			expect(await report(unanswered(400, "http_request_error", "malformed resource URL")))
				.toEqual({ outcome: "unavailable", reason: "malformed resource URL" });

			expect(await report(unanswered(404, "destination_not_found", "fetch failed: ENOTFOUND")))
				.toEqual({ outcome: "unavailable", reason: "fetch failed: ENOTFOUND" });

		});

	});

});
