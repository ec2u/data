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
import { uuid } from "@kxta/core/uuid.js";
import { Lead, Scan, Scanner } from "@kxta/sync/lead.js";
import { randomUUID } from "node:crypto";


/**
 * Ingestion pipeline feeding the datasets of the EC2U Knowledge Hub.
 */
export type Pipe = State<typeof Pipe>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Ingestion pipeline feeding the datasets of the EC2U Knowledge Hub.
 */
export function Pipe() {
	return resource(Entity, Scanner, {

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
			captive: true,

			forward: core.lead,

			name: "Resource Leads",
			description: "Partial descriptions of resources the pipeline states."

		}),

		scans: multiple(reference(Scan), {

			foreign: true,
			captive: true,

			forward: core.scan,

			name: "Lead Scans",
			description: "Scans run by the pipeline over the retention period, each with its outcome."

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

/**
 * Identifies a lead stated by a pipe.
 *
 * The same key always names the same lead of a pipe, so that a source re-read on a later run finds the leads it
 * already stated, while equal keys used by different pipes never name the same lead.
 *
 * @param pipe The identifier of the pipe stating the lead
 * @param key The key the pipe names the described resource with
 *
 * @returns The identifier of the lead stated by `pipe` under `key`
 */
export function getLeadId(pipe: Reference, key: string): Reference {

	return `urn:uuid:${uuid(`${pipe} ${key}`)}`;

}

/**
 * Identifies a new scan of a pipe.
 *
 * @returns A fresh identifier, never naming a scan stated before
 */
export function getScanId(): Reference {

	return `urn:uuid:${randomUUID()}`;

}

/**
 * Identifies the merge of a resource.
 *
 * The same resource always names the same merge, so that each merge replaces the record of the one before.
 *
 * @param resource The identifier of the merged resource
 *
 * @returns The identifier of the merge of `resource`
 */
export function getMergeId(resource: Reference): Reference {

	return `urn:uuid:${uuid(resource)}`;

}
