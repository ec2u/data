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

import { taxonomies } from "@ec2u/data-shared/taxonomies/index.js";
import { describe, expect, it } from "vitest";
import { getTaxonomyId, isBrowsed, isInBranch } from "./index.core.js";


const taxonomy = `${taxonomies.id}units`;

const root = `${taxonomy}/unit`;
const child = `${root}/institute`;
const grandchild = `${child}/virtual`;
const sibling = `${taxonomy}/association`;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

describe("getTaxonomyId", () => {

	it("names the taxonomy itself", async () => {
		expect(getTaxonomyId(taxonomy)).toBe(taxonomy);
	});

	it("names the taxonomy a concept belongs to at any depth", async () => {
		expect(getTaxonomyId(root)).toBe(taxonomy);
		expect(getTaxonomyId(grandchild)).toBe(taxonomy);
	});

	it("rejects an identifier outside the taxonomies", async () => {
		expect(() => getTaxonomyId("https://example.org/units/unit")).toThrow(RangeError);
		expect(() => getTaxonomyId(taxonomies.id)).toThrow(RangeError);
	});

});

describe("isInBranch", () => {

	it("holds the root", async () => {
		expect(isInBranch(root, root)).toBe(true);
	});

	it("holds the concepts standing under the root at any depth", async () => {
		expect(isInBranch(root, child)).toBe(true);
		expect(isInBranch(root, grandchild)).toBe(true);
	});

	it("holds every concept of a taxonomy rooted at the taxonomy itself", async () => {
		expect(isInBranch(taxonomy, sibling)).toBe(true);
		expect(isInBranch(taxonomy, grandchild)).toBe(true);
	});

	it("leaves out the concepts standing beside or above the root", async () => {
		expect(isInBranch(root, sibling)).toBe(false);
		expect(isInBranch(child, root)).toBe(false);
	});

	it("leaves out a concept whose identifier extends the root within a path segment", async () => {
		expect(isInBranch(root, `${root}s`)).toBe(false);
	});

});

describe("isBrowsed", () => {

	const top = { id: root, broader: [] };
	const beside = { id: sibling, broader: [] };
	const under = { id: child, broader: [{ id: root }] };
	const deeper = { id: grandchild, broader: [{ id: child }] };

	const concepts = [top, beside, under, deeper];

	describe("rooted at a taxonomy", () => {

		it("returns the top concepts when none is named", async () => {
			expect(concepts.filter(concept => isBrowsed(concept, taxonomy))).toEqual([top, beside]);
			expect(concepts.filter(concept => isBrowsed(concept, taxonomy, []))).toEqual([top, beside]);
		});

		it("returns the concepts named", async () => {
			expect(concepts.filter(concept => isBrowsed(concept, taxonomy, [beside.id, deeper.id])))
				.toEqual([beside, deeper]);
		});

	});

	describe("rooted at a concept", () => {

		it("returns the concepts standing directly under the root when none is named", async () => {
			expect(concepts.filter(concept => isBrowsed(concept, root))).toEqual([under]);
			expect(concepts.filter(concept => isBrowsed(concept, root, []))).toEqual([under]);
		});

		it("returns the concepts named that stand in the branch", async () => {
			expect(concepts.filter(concept => isBrowsed(concept, root, [top.id, beside.id, deeper.id])))
				.toEqual([top, deeper]);
		});

	});

});
