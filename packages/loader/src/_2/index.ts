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

import { base, Entity } from "@ec2u/data-shared";
import { reference } from "@grafctory/blue/reference";
import { id, multiple, required, resource, type ResourceShape } from "@grafctory/blue/resource";
import { iri, string } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import type { Lazy, Optional, Value } from "@grafctory/core";
import { base as space, resolve } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { digest } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";


/**
 * A resource as one data source describes it.
 *
 * Holds whatever members of the published resource the source states, none of them required; the composed resource
 * alone is checked against its shape.
 *
 * @typeParam S The shape of the published resource
 */
export type Fragment<S extends Lazy<ResourceShape>> = Partial<State<S>>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Pipeline ingesting a data source into partial descriptions of resources.
 */
export function Pipe() {
	return resource(Entity, {

		name: "Ingestion Pipeline",
		description: "Pipeline ingesting a data source into partial descriptions of resources."

	}, {

		leads: multiple(reference(Lead), {

			foreign: true,
			forward: space.lead,

			name: "Source Leads",
			description: "Partial descriptions of resources taken from the ingested data source."

		})

	});
}

/**
 * Partial description of a resource, as stated by a single data source.
 *
 * Leads referencing the same resource are what the resource is composed from; the pipeline stating a lead knows what
 * its fragment holds, so the lead itself stays the same for every kind of resource.
 */
export function Lead() {
	return resource({

		name: "Source Lead",
		description: "Partial description of a resource, as stated by a single data source."

	}, {

		id: id(),

		resource: required(iri, {

			name: "Described Resource",
			description: "Resource the description applies to."

		}),

		pipe: required(reference(Pipe), {

			forward: space,
			reverse: space.lead,

			name: "Ingestion Pipeline",
			description: "Pipeline ingesting the data source the description is taken from."

		}),

		authority: required(string("primary", "secondary", "derived"), {

			name: "Source Authority",
			description: dedent`
				Standing of the source the stated facts are taken from.

				- \`primary\`: taken from an official record of the resource, as kept by its owner or by a public body
				- \`secondary\`: taken from a source describing the resource without being an official record of it
				- \`derived\`: produced from other descriptions of the resource
			`

		}),

		fragment: required(string, {

			name: "Partial Resource",
			description: "Resource members stated by the data source, serialised as JSON."

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Checks whether a value changed since it was last stated.
 *
 * Compares content rather than serialisation, so that object members stated in another order make no difference;
 * array items are compared in order.
 *
 * @param pending The value waiting to replace the current one
 * @param current The value as held so far, if any
 *
 * @returns true if `current` is missing or differs in content from `pending`; false otherwise
 */
export function isChanged(pending: Value, current: Optional<Value>): boolean {

	return current === undefined || digest(current) !== digest(pending);

}


/**
 * Identifies a pipeline.
 *
 * @param code The code naming the pipeline, unique among all pipelines whatever the dataset they state leads on
 *
 * @returns The identifier of the pipeline named `code`
 */
export function getPipeId(code: string): Reference {

	return resolve(base, `/pipes/${encodeURIComponent(code)}`);

}

/**
 * Identifies a lead stated by a pipeline.
 *
 * The same key always names the same lead of a pipeline, so that a source re-read on a later run finds the leads it
 * already stated, while equal keys used by different pipelines never name the same lead.
 *
 * @param pipe The identifier of the pipeline stating the lead
 * @param key The key the pipeline names the described resource with
 *
 * @returns The identifier of the lead stated by `pipe` under `key`
 */
export function getLeadId(pipe: Reference, key: string): Reference {

	return `${pipe}/${encodeURIComponent(key)}`;

}
