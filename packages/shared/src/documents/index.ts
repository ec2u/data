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

import { base, Dataset, EC2U, ec2u, Entity, harvested, licenses } from "@ec2u/data-shared";
import { Organization } from "@ec2u/data-shared/organizations/index.js";
import { Person } from "@ec2u/data-shared/persons/index.js";
import { Resource } from "@ec2u/data-shared/resources/index.js";
import { DocumentConcept } from "@ec2u/data-shared/taxonomies/documents.js";
import { EuroSciVocConcept } from "@ec2u/data-shared/taxonomies/euroscivoc.js";
import { StakeholderConcept } from "@ec2u/data-shared/taxonomies/stakeholders.js";
import { dct } from "@ec2u/data-shared/vocabularies/dct.js";
import { schema } from "@ec2u/data-shared/vocabularies/schema/index.js";
import { dictionary } from "@grafctory/blue/dictionary";
import { reference } from "@grafctory/blue/reference";
import { multiple, optional, required, resource } from "@grafctory/blue/resource";
import { date, iri, markdown, string, tag, text } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { resolve } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import type { Reference } from "@grafctory/qest/state";
import * as uuid from "uuid";


export const documents = immutable({

	id: resolve(base, "/documents/"),

	dataset: base,

	label: "EC2U Documents",

	title: { en: "EC2U Institutional Documents" },
	alternative: { en: "EC2U Documents" },
	description: { en: harvested("Regulations, policies and other governance documents shared by EC2U universities.") },

	publisher: EC2U,

	rights: "Copyright © 2022-2025 EC2U Alliance",
	license: [licenses.CCBYNCND40.id],

	created: "2023-07-12",
	issued: "2023-07-15"

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type Documents = State<typeof Documents>;
export type Document = State<typeof Document>;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Documents() {
	return resource(Dataset, {

		name: documents.alternative,
		description: documents.description

	}, {

		resources: multiple(reference(Document))

	});
}

export function Document() {
	return resource(Resource, {

		space: dct,
		class: ec2u.Document,

		name: "EC2U Document",
		description: "A regulation, policy or other governance document shared by an EC2U university."

	}, {

		url: multiple(iri, {

			forward: schema,

			description: "Web addresses of the online versions of the document."

		}),

		identifier: optional(text, {
			description: "Formal identifier assigned to the document by its publisher."
		}),

		language: multiple(tag, {
			description: "Languages the document is written in."
		}),

		title: required(dictionary(text(), {
			uniqueLang: true,
			hasLanguage: ["en"]
		}), {
			description: "Official title of the document."
		}),

		description: optional(dictionary(markdown(), {
			uniqueLang: true,
			hasLanguage: ["en"]
		}), {
			description: "Summary of the content of the document."
		}),

		creator: optional(reference(Person), {
			description: "Person primarily responsible for the content of the document."
		}),

		contributor: multiple(reference(Person), {
			description: "Other persons who contributed to the content of the document."
		}),

		publisher: optional(reference(Organization), {
			description: "Organization responsible for issuing the document."
		}),

		created: optional(date, {
			description: "Date of creation of the document."
		}),

		issued: optional(date, {
			description: "Date of formal issuance of the document."
		}),

		modified: optional(date, {
			description: "Date of the latest modification of the document."
		}),

		valid: optional(text, {
			description: "Period during which the document is in force."
		}),

		rights: optional(text, {
			description: "Statement of the copyright held over the document."
		}),

		accessRights: optional(dictionary(markdown(), {
			uniqueLang: true,
			hasLanguage: ["en"]
		}), {
			description: "Statement of who may access the document and under which conditions."
		}),

		license: optional(reference(Entity), {
			description: "Legal document granting permission to use the document."
		}),

		type: multiple(reference(DocumentConcept), {

			forward: dct.type,

			description: dedent`
				Categories of governance document the document falls under.

				Drawn from the [EC2U Document Types](/taxonomies/documents/) taxonomy.
			`

		}),

		subject: multiple(reference(EuroSciVocConcept), {
			description: dedent`
				Topics the document is about.

				Drawn from the [EuroSciVoc](/taxonomies/euroscivoc/) taxonomy.
			`
		}),

		audience: multiple(reference(StakeholderConcept), {
			description: dedent`
				Stakeholder groups the document is intended for.

				Drawn from the [EC2U Stakeholders](/taxonomies/stakeholders/) taxonomy.
			`
		}),

		relation: multiple(reference(Document), {
			description: "Other documents the document is related to."
		}),

		digest: required(string, {

			forward: ec2u,

			hidden: true,

			name: "Source Digest",
			description: "A unique identification of the content the source entry carried when it was read."

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Identifies a document listed by an EC2U university.
 *
 * The same key always names the same document within a university, so that a listing re-read on a later run restates
 * the documents it already stood for, while equal keys listed by different universities never name the same document.
 *
 * @param university The identifier of the university listing the document
 * @param key The key the listing names the document with
 *
 * @returns The identifier of the document listed under `key` by `university`
 */
export function getDocumentId(university: Reference, key: string): Reference {

	return resolve(documents.id, uuid.v3(key, uuid.v3(university, uuid.v3.URL)));

}
