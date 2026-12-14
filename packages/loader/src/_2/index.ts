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

import { base, Dataset, ec2u, Entity } from "@ec2u/data-shared";
import { University } from "@ec2u/data-shared/universities/index.js";
import { reference } from "@grafctory/blue/reference";
import { nonempty, optional, resource } from "@grafctory/blue/resource";
import type { State } from "@grafctory/blue/value";
import { resolve } from "@grafctory/core/resource";
import { Reference } from "@grafctory/qest/state";


/**
 * Ingestion pipeline feeding the datasets of the EC2U Knowledge Hub.
 */
export type Pipe = State<typeof Pipe>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Ingestion pipeline feeding the datasets of the EC2U Knowledge Hub.
 */
export function Pipe() {
	return resource(Entity, {

		space: ec2u,

		name: "EC2U Pipeline",
		description: "Ingestion pipeline feeding the datasets of the EC2U Knowledge Hub."

	}, {

		university: optional(reference(University), {

			name: "Source University",
			description: "EC2U university publishing the data source the pipeline ingests."

		}),

		datasets: nonempty(reference(Dataset), {

			forward: ec2u.dataset,

			name: "Target Datasets",
			description: "Datasets publishing the resources the pipeline ingests."

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Identifies a pipeline.
 *
 * @param code The code naming the pipeline, unique among all pipelines whatever the dataset their leads describe
 *
 * @returns The identifier of the pipeline named `code`
 */
export function getPipeId(code: string): Reference {

	return resolve(base, `/pipes/${encodeURIComponent(code)}`);

}
