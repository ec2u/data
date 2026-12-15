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

import { base, Dataset, ec2u, EC2U, licenses } from "@ec2u/data-shared";
import { reference } from "@grafctory/blue/reference";
import { dictionary } from "@grafctory/blue/dictionary";
import { multiple, nonempty, optional, resource } from "@grafctory/blue/resource";
import { markdown, text } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { resolve } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";
import { Resource } from "../resources/index.js";
import { dedent } from "@grafctory/core/strings";
import type { Reference } from "@grafctory/qest/state";
import { dct } from "../vocabularies/dct.js";


export const pipelines = immutable({

	id: resolve(base, "/pipelines/"),

	dataset: base,

	label: "EC2U Pipelines",

	title: { en: "EC2U Data Pipelines" },
	alternative: { en: "EC2U Pipelines" },
	description: {
		en: "Automated processes feeding the hub datasets, with the sources they read, how they process them and their use of AI."
	},

	publisher: EC2U,

	rights: "Copyright © 2026 EC2U Alliance",
	license: [licenses.CCBYNCND40.id],

	created: "2026-12-14"

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type Pipelines = State<typeof Pipelines>;
export type Pipeline = State<typeof Pipeline>;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Pipeline() {
	return resource(Resource, {

		space: ec2u,
		class: ec2u.Pipeline,

		name: "EC2U Pipeline",
		description: dedent`
			Automated process feeding Knowledge Hub datasets, harvesting external sources or deriving from stored data.
		`

	}, {

		title: optional(dictionary(text(), {

			uniqueLang: true,
			hasLanguage: ["en"]

		}), {

			forward: dct.title,

			name: "Title",
			description: dedent`
				Name of the pipeline, stating the dataset it feeds, the university it serves and the source it reads.
			`

		}),

		description: optional(dictionary(markdown(), {

			uniqueLang: true,
			hasLanguage: ["en"]

		}), {

			forward: dct.description,

			name: "Description",
			description: dedent`
				Integration notes of the pipeline, stating the sources it reads, how it reads them and their history.
			`

		}),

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

export function Pipelines() {
	return resource(Dataset, {

		name: pipelines.alternative,
		description: pipelines.description

	}, {

		resources: multiple(reference(Pipeline))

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
