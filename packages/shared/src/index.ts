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

export * from "./index.core.js"; // ;( ahead of the imports below, which reach back here through import cycles

import { Organization } from "@ec2u/data-shared/organizations/index.js";
import { Resource } from "@ec2u/data-shared/resources/index.js";
import { EuroSciVocConcept } from "@ec2u/data-shared/taxonomies/euroscivoc.js";
import { dct } from "@ec2u/data-shared/vocabularies/dct.js";
import { dictionary } from "@grafctory/blue/dictionary";
import { reference } from "@grafctory/blue/reference";
import { multiple, nonempty, optional, required, resource } from "@grafctory/blue/resource";
import { date, markdown, text } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { dedent } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import { base, EC2U, ec2u, Entity, licenses, rdfs } from "./index.core.js";
import { pipelines } from "./pipelines/index.js";
import type { Reference } from "@grafctory/qest/state";
import { resolve } from "@grafctory/core/resource";
import { University } from "./universities/index.js";


export const datasets = immutable({

	id: base,

	dataset: base, // the catalogue lists itself among the datasets it publishes

	label: "EC2U Datasets",

	title: { en: "EC2U Dataset Catalogue" },
	alternative: { en: "EC2U Datasets" },
	description: { en: "Descriptions and licensing terms of the datasets published on the EC2U Knowledge Hub." },

	publisher: EC2U,

	rights: "Copyright © 2022-2025 EC2U Alliance",
	license: [licenses.CCBYNCND40.id],

	created: "2022-06-15"

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type Datasets = State<typeof Datasets>;
export type Dataset = State<typeof Dataset>;
export type Pipeline = State<typeof Pipeline>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Datasets() {
	return resource(Dataset, {

		name: datasets.alternative,
		description: datasets.description

	}, {

		resources: multiple(reference(Dataset))

	});
}

export function Dataset() {
	return resource(Resource, {

		space: dct,
		class: ec2u.Dataset,

		name: "EC2U Dataset",
		description: dedent`
			A dataset published on the EC2U Knowledge Hub.

			> [!IMPORTANT]
			> Not intended for use in isolation: it factors the properties shared by the specialised dataset models.
		`

	}, {

		title: required(dictionary(text(), {
			uniqueLang: true,
			hasLanguage: ["en"]
		}), {
			description: "Formal title of the dataset."
		}),

		alternative: optional(dictionary(text(), {
			uniqueLang: true,
			hasLanguage: ["en"]
		}), {
			description: "Short title the dataset is also known by."
		}),

		description: required(dictionary(markdown(), {
			uniqueLang: true,
			hasLanguage: ["en"]
		}), {
			description: "Account of the content of the dataset."
		}),


		created: optional(date, {
			description: "Date of creation of the dataset."
		}),

		issued: optional(date, {
			description: "Date of formal issuance of the dataset."
		}),

		modified: optional(date, {
			description: "Date of the latest modification of the dataset."
		}),


		publisher: optional(reference(Organization), {
			description: "Organization responsible for making the dataset available."
		}),

		source: optional(reference(Entity), {
			description: "Resource the dataset is derived from."
		}),

		rights: optional(text, {
			description: "Statement of the rights held over the dataset."
		}),

		license: multiple(reference(Entity), {
			description: "Legal documents granting permission to use the dataset."
		}),

		accessRights: optional(dictionary(markdown(), {
			uniqueLang: true,
			hasLanguage: ["en"]
		}), {
			description: "Statement of who may access the dataset and under which conditions."
		}),


		subject: multiple(reference(EuroSciVocConcept), {
			description: dedent`
				Topics the dataset is about.

				Drawn from the [EuroSciVoc](/taxonomies/euroscivoc/) taxonomy.
			`
		}),


		pipelines: multiple(reference(Pipeline), {

			foreign: true,

			forward: ec2u.pipeline,

			name: "Pipelines",
			description: dedent`
				Automated processes feeding the dataset.
			`

		}),

		resources: multiple(reference(Resource), {

			foreign: true,

			forward: rdfs.member,

			description: "Resources published in the dataset."

		}),

	});
}


export function Pipeline() {
	return resource(Entity, {

		space: ec2u,
		class: ec2u.Pipeline,

		name: "EC2U Pipeline",
		description: dedent`
			Automated process feeding Knowledge Hub datasets, harvesting external sources or deriving from stored data.
		`

	}, {

		university: optional(reference(University)),

		targets: nonempty(reference(Dataset), {

			forward: ec2u.target,
			reverse: ec2u.pipeline,

			name: "Target Datasets",
			description: dedent`
				Datasets the pipeline feeds.
			`

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Identifies a pipeline.
 *
 * @param code The code naming the pipeline, unique among all pipelines whatever the datasets they target
 *
 * @returns The identifier of the pipeline named `code`
 */
export function getPipelineId(code: string): Reference {

	return resolve(pipelines.id, encodeURIComponent(code));

}
