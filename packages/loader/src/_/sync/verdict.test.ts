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
import { assess, delay, pause, streak, type Verdict } from "./verdict.js";


const today = "2026-11-24";


describe("assess()", () => {

	describe("unknown entries", () => {

		it("completes an entry never recorded", async () => {
			expect(assess(undefined, "a", today)).toBe("new");
		});

		it("completes an entry whose record states no key", async () => {
			expect(assess({}, "a", today)).toBe("new");
		});

	});

	describe("current entries", () => {

		it("skips an entry reading as it did", async () => {
			expect(assess({ digest: "a", tried: "2026-11-01", succeeded: "2026-11-01" }, "a", today)).toBe("current");
		});

		it("treats an entry recorded without dates as current", async () => {
			expect(assess({ digest: "a" }, "a", today)).toBe("current");
			expect(assess({ digest: "a" }, "b", today)).toBe("changed");
		});

	});

	describe("changing entries", () => {

		it("completes the first change at once", async () => {
			expect(assess({ digest: "a", tried: today, succeeded: today }, "b", today)).toBe("changed");
		});

		it("completes the second change in a row at once", async () => {
			expect(assess({ digest: "a", tried: today, succeeded: today, changes: 1 }, "b", today)).toBe("changed");
		});

		it("makes the third change in a row wait a day", async () => {
			expect(assess({ digest: "a", tried: today, succeeded: today, changes: 2 }, "b", today)).toBe("waiting");
			expect(assess({ digest: "a", tried: "2026-11-23", succeeded: "2026-11-23", changes: 2 }, "b", today))
				.toBe("changed");
		});

		it("makes later changes wait twice as long each time", async () => {
			expect(assess({ digest: "a", tried: "2026-11-23", succeeded: "2026-11-23", changes: 3 }, "b", today))
				.toBe("waiting");
			expect(assess({ digest: "a", tried: "2026-11-22", succeeded: "2026-11-22", changes: 3 }, "b", today))
				.toBe("changed");
			expect(assess({ digest: "a", tried: "2026-11-21", succeeded: "2026-11-21", changes: 4 }, "b", today))
				.toBe("waiting");
			expect(assess({ digest: "a", tried: "2026-11-20", succeeded: "2026-11-20", changes: 4 }, "b", today))
				.toBe("changed");
		});

		it("skips an entry that reads the same again, however often it changed", async () => {
			expect(assess({ digest: "a", tried: today, succeeded: today, changes: 9 }, "a", today)).toBe("current");
		});

	});

	describe("failing entries", () => {

		it("waits until the next day after a first failure", async () => {
			expect(assess({ digest: "a", tried: today, succeeded: "2026-11-22", failures: 1 }, "a", today))
				.toBe("waiting");
			expect(assess({ digest: "a", tried: "2026-11-23", succeeded: "2026-11-22", failures: 1 }, "a", today))
				.toBe("retry");
		});

		it("waits a day after a failure recorded without a count", async () => {
			expect(assess({ digest: "a", tried: today, succeeded: "2026-11-22" }, "a", today)).toBe("waiting");
			expect(assess({ digest: "a", tried: "2026-11-23", succeeded: "2026-11-22" }, "a", today)).toBe("retry");
		});

		it("waits twice as long after each further failure in a row", async () => {
			expect(assess({ digest: "a", tried: "2026-11-23", succeeded: "2026-11-01", failures: 2 }, "a", today))
				.toBe("waiting");
			expect(assess({ digest: "a", tried: "2026-11-22", succeeded: "2026-11-01", failures: 2 }, "a", today))
				.toBe("retry");
			expect(assess({ digest: "a", tried: "2026-11-21", succeeded: "2026-11-01", failures: 3 }, "a", today))
				.toBe("waiting");
			expect(assess({ digest: "a", tried: "2026-11-20", succeeded: "2026-11-01", failures: 3 }, "a", today))
				.toBe("retry");
		});

		it("waits at most 30 days", async () => {
			expect(assess({ digest: "a", tried: "2026-10-26", succeeded: "2026-08-01", failures: 9 }, "a", today))
				.toBe("waiting");
			expect(assess({ digest: "a", tried: "2026-10-25", succeeded: "2026-08-01", failures: 9 }, "a", today))
				.toBe("retry");
		});

		it("waits as long for an entry that never succeeded", async () => {
			expect(assess({ digest: "a", tried: today, failures: 1 }, "a", today)).toBe("waiting");
			expect(assess({ digest: "a", tried: "2026-11-23", failures: 1 }, "a", today)).toBe("retry");
		});

		it("waits whether or not the entry changed", async () => {
			expect(assess({ digest: "a", tried: today, failures: 1 }, "b", today)).toBe("waiting");
			expect(assess({ digest: "a", tried: "2026-11-23", succeeded: "2026-11-01", failures: 2 }, "b", today))
				.toBe("waiting");
		});

		it("counts a change found once the wait is over", async () => {
			expect(assess({ digest: "a", tried: "2026-11-23", succeeded: "2026-11-22" }, "b", today)).toBe("changed");
		});

	});

});

describe("streak()", () => {

	it("counts one more change for a changed page", async () => {
		expect(streak("changed", { digest: "a", changes: 2 })).toBe(3);
		expect(streak("changed", { digest: "a" })).toBe(1);
	});

	it("keeps the count of an entry tried again", async () => {
		expect(streak("retry", { digest: "a", changes: 2 })).toBe(2);
		expect(streak("retry", { digest: "a" })).toBe(0);
	});

	it.each<Verdict>(["new", "current", "waiting"])("counts no change for a %s entry", async verdict => {
		expect(streak(verdict, { digest: "a", changes: 2 })).toBe(0);
	});

});

describe("delay()", () => {

	it("grows from the third change in a row, up to 30 days", async () => {
		expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(delay)).toEqual([0, 0, 1, 2, 4, 8, 16, 30, 30]);
	});

});

describe("pause()", () => {

	it("doubles from a day with every failure in a row, up to 30 days", async () => {
		expect([1, 2, 3, 4, 5, 6, 7].map(pause)).toEqual([1, 2, 4, 8, 16, 30, 30]);
	});

	it("waits a day for a failure never counted", async () => {
		expect(pause(0)).toBe(1);
	});

});
