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

import { Unit } from "@ec2u/data-shared/units/index.js";
import { dictionary } from "@grafctory/blue/dictionary";
import { reference } from "@grafctory/blue/reference";
import { id, multiple, optional, required, resource } from "@grafctory/blue/resource";
import { date, iri, string, text } from "@grafctory/blue/string";
import { createNamespace, resolve } from "@grafctory/core/resource";
import { base } from "@ec2u/data-shared";
import { Page } from "@kxta/data-store";


/**
 * The terms claims are stated with, private to the units pipeline as nothing a claim states is published as such.
 */
export const terms = createNamespace(resolve(base, "terms#"), [

	"Claim",
	"Facts",

	"unit",
	"kind",
	"producer",
	"basis",
	"stated",
	"key",
	"page",
	"parent",
	"facts"

]);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A partial record of one unit, stated by one producer with an authority of its own.
 *
 * A unit is composed from its claims, each fact taken from the claim of highest authority stating it. A lead is the
 * claim a discovery agent states: it keeps its unit in existence, while claims of any other kind only complement it.
 * Claims are private state of the pipeline; only the units composed from them are published.
 */
export function Claim() {
	return resource({

		space: terms,
		class: terms.Claim,

		name: "Claim",
		description: "A partial record of one unit, stated by one producer with an authority of its own."

	}, {

		id: id(),

		producer: required(string, {

			name: "Producer",
			description: "The seed or curation subtask stating the claim, which its authority is ranked by."

		}),

		basis: optional(string, {

			name: "Basis",
			description: "The digest of what the claim was made from, so it is made again only when that changes."

		}),

		stated: required(date, {

			name: "Stated",
			description: "The day the claim was last stated."

		}),


		kind: required(string("lead", "extract", "enrich", "link"), {

			name: "Kind",
			description: "What stated the claim: discovery, page extraction, translation and classification, or linking."

		}),


		key: optional(string, {

			name: "Key",
			description: "The key the seed lists the unit under; stated by leads only."

		}),

		parent: optional(string, {

			name: "Parent Hint",
			description: "The key the seed lists the parent unit under, as hinted by how the seed nests its units."

		}),


		facts: required(Facts, {

			name: "Facts",
			description: "What the claim states about the unit, each fact named as the published unit names it."

		}),


		unit: required(reference(Unit), {

			name: "Unit",
			description: "The unit the claim is about, as matched by the reconciler."

		}),

		page: optional(reference(Page), {

			name: "Page",
			description: "The page the claim was read from, if any."

		})

	});
}

/**
 * The facts a claim states about a unit.
 *
 * Mirrors the members of the published unit a claim may state, every one optional, as no claim states a whole unit.
 */
export function Facts() {
	return resource({

		space: terms,
		class: terms.Facts,

		name: "Claim Facts",
		description: "The facts a claim states about a unit, each optional and named as the published unit names it."

	}, {

		identifier: optional(string, {

			name: "Code",
			description: "The code the university identifies the unit with."

		}),


		prefLabel: optional(dictionary(text()), {

			name: "Name",
			description: "The name of the unit, by language."

		}),

		altLabel: optional(string, {

			name: "Acronym",
			description: "The short name of the unit."

		}),

		definition: optional(dictionary(text()), {

			name: "Description",
			description: "What the unit does, by language."

		}),

		type: optional(dictionary(text()), {

			name: "Kind",
			description: "The kind of unit in the terms of its own university."

		}),

		keyword: multiple(text, {

			name: "Keywords",
			description: "Free-text terms characterising the activities of the unit."

		}),

		homepage: multiple(iri, {

			name: "Web",
			description: "The web pages of the unit."

		}),

		mbox: multiple(string, {

			name: "Email",
			description: "The email addresses of the unit."

		}),


		classification: multiple(iri, {

			name: "Type",
			description: "The EC2U unit types the unit is classified under."

		}),

		subject: multiple(iri, {

			name: "Topics",
			description: "The research topics the unit is concerned with."

		}),

		unitOf: multiple(iri, {

			name: "Parents",
			description: "The organisations and virtual institutes the unit belongs to."

		}),

		hasHead: multiple(iri, {

			name: "Heads",
			description: "The people leading the unit."

		})

	});
}
