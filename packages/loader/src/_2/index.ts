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
import { multiple, nonempty, optional, resource } from "@grafctory/blue/resource";
import type { State } from "@grafctory/blue/value";
import { base as core, resolve } from "@grafctory/core/resource";
import { Reference } from "@grafctory/qest/state";
import { Execution, Lead, Pipeline } from "@kxta/sync/lead.js";
import { createHash, randomUUID } from "node:crypto";


/**
 * Ingestion pipeline feeding the datasets of the EC2U Knowledge Hub.
 */
export type Pipe = State<typeof Pipe>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Ingestion pipeline feeding the datasets of the EC2U Knowledge Hub.
 */
export function Pipe() {
	return resource(Entity, Pipeline, {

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

		}),


		leads: multiple(reference(Lead), {

			foreign: true,
			forward: core.lead,

			name: "Resource Leads",
			description: "Partial descriptions of resources the pipeline states."

		}),

		executions: multiple(reference(Execution), {

			foreign: true,
			captive: true,

			forward: core.execution,

			name: "Pipeline Executions",
			description: "Executions of the pipeline over the retention period, each with its outcome."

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

	return resolve(base, `/pipelines/${encodeURIComponent(code)}`);

}

/**
 * Identifies a lead stated by a pipeline.
 *
 * The same key always names the same lead of a pipeline, so that a source re-read on a later run finds the leads it
 * already stated, while equal keys used by different pipelines never name the same lead.
 *
 * @param pipeline The identifier of the pipeline stating the lead
 * @param key The key the pipeline names the described resource with
 *
 * @returns The identifier of the lead stated by `pipeline` under `key`
 */
export function getLeadId(pipeline: Reference, key: string): Reference {

	return `${pipeline}/${encodeURIComponent(key)}`;

}

/**
 * Identifies a new execution of a pipeline.
 *
 * @returns A fresh identifier, never naming an execution stated before
 */
export function getExecutionId(): Reference {

	return resolve(base, `/executions/${randomUUID()}`);

}

/**
 * Identifies the build of a resource.
 *
 * The same resource always names the same build, so that each build replaces the record of the one before.
 *
 * @param resource The identifier of the built resource
 *
 * @returns The identifier of the build of `resource`
 */
export function getBuildId(resource: Reference): Reference {

	return resolve(base, `/builds/${createHash("sha256").update(resource).digest("hex")}`);

}
