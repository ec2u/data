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

import { base, Dataset, EC2U, ec2u, harvested, licenses } from "@ec2u/data-shared";
import { Resource } from "@ec2u/data-shared/resources/index.js";
import { SKOSConcept, SKOSConceptScheme } from "@ec2u/data-shared/vocabularies/skos.js";
import { reference } from "@grafctory/blue/reference";
import { multiple, optional, required, resource } from "@grafctory/blue/resource";
import { string } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { resolve } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";
import type { Reference } from "@grafctory/qest/state";


// never read from taxonomy modules at load time: they are imported cyclically by the shapes below

export const taxonomies = immutable({

	id: resolve(base, "/taxonomies/"),

	dataset: base,

	label: "EC2U Taxonomies",

	title: { en: "EC2U Taxonomies" },
	alternative: { en: "EC2U Taxonomies" },
	description: { en: harvested(
		"Standardised taxonomies classifying hub resources by topic, level or type, with sourced, cross-linked concepts."
	) },

	publisher: EC2U,

	rights: "Copyright © 2022-2025 EC2U Alliance",
	license: [licenses.CCBYNCND40.id],

	created: "2021-09-06",
	issued: "2021-09-06"

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type Taxonomy = State<typeof Taxonomy>;
export type Concept = State<typeof Concept>;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Taxonomies() {
	return resource(Dataset, {

		pattern: taxonomies.id,

		name: { en: "EC2U Taxonomies" },
		description: { en: "Standardised topic taxonomies and other concept schemes for classifying resources." }

	}, {

		resources: multiple(reference(Taxonomy))

	});
}

export function Taxonomy() {
	return resource(Dataset, SKOSConceptScheme, {

		space: ec2u,
		class: ec2u.Taxonomy,
		pattern: `${taxonomies.id}{taxonomy}`,

		name: "EC2U Taxonomy",
		description: "A standardised topic taxonomy or other concept scheme for classifying resources."

	}, {

		version: optional(string, {

			name: "Version",
			description: "Release of the taxonomy, as identified by its publisher."

		}),

		resources: multiple(reference(Concept)),

		hasConcept: multiple(reference(Concept)),
		hasTopConcept: multiple(reference(Concept))

	});
}

export function Concept() {
	return resource(Resource, SKOSConcept, {

		space: ec2u,
		class: ec2u.Concept,
		pattern: `${taxonomies.id}*`,

		name: "EC2U Concept",
		description: "A concept for classifying resources, as defined by a taxonomy."

	}, {

		inScheme: required(reference(Taxonomy)),
		topConceptOf: optional(reference(Taxonomy)),

		dataset: required(reference(Taxonomy)),

		broader: multiple(reference(Concept)),
		broaderTransitive: multiple(reference(Concept)),
		narrower: multiple(reference(Concept)),
		related: multiple(reference(Concept)),
		exactMatch: multiple(reference(Concept)),

		digest: required(string, {

			hidden: true,

			name: "Source Digest",
			description: "A unique identification of the content the source entry carried when it was read."

		}),

		embedding: required(string, {

			hidden: true,

			name: "Semantic Embedding",
			description: `
				The position of the meaning of the concept in a semantic space, encoded in compact textual form, to be
				decoded back to a vector before it is compared to another embedding.
			`

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function getConceptId(taxonomy: Taxonomy, path: string): Reference {

	return `${(taxonomy.id)}/${path.split("/").map(encodeURIComponent).join("/")}`;

}
