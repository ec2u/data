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
import { createNamespace, resolve } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { digest } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";


/**
 * The terms resource reports are stated with, private to the loader as only composed resources are published.
 */
export const terms = createNamespace(resolve(base, "terms#"), [

	"Report",
	"Reporter",

	"resource",
	"reporter",
	"report",
	"authority",
	"fragment"

]);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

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
 * Partial description of a resource, as stated by a single data source.
 *
 * Reports referencing the same resource are what the resource is composed from; the agent stating a report knows what
 * its fragment holds, so the report itself stays the same for every kind of resource.
 */
export function Report() {
	return resource({

		space: terms,
		class: terms.Report,

		name: "Report",
		description: "Partial description of a resource, as stated by a single data source."

	}, {

		id: id(),

		resource: required(iri, {

			name: "Described Resource",
			description: "Resource the description applies to."

		}),

		reporter: required(reference(Reporter), {

			forward: terms,
			reverse: terms.report,

			name: "Reporting Agent",
			description: "Agent stating the description."

		}),

		authority: required(string("primary", "secondary", "derived"), {

			name: "Source Authority",
			description: dedent`
				Standing of the source the reported facts are taken from.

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

/**
 * Agent stating partial descriptions of resources.
 */
export function Reporter() {
	return resource(Entity, {

		space: terms,
		class: terms.Reporter,

		name: "Reporter",
		description: "Agent stating partial descriptions of resources."

	}, {

		reports: multiple(reference(Report), {

			foreign: true,
			forward: terms.report,

			name: "Stated Reports",
			description: "Partial descriptions of resources stated by the agent."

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
 * Identifies a report stated by an agent.
 *
 * The same key always names the same report of an agent, so that a source re-read on a later run finds the reports
 * it already stated, while equal keys used by different agents never name the same report.
 *
 * @param reporter The identifier of the agent stating the report
 * @param key The key the agent names the reported resource with
 *
 * @returns The identifier of the report stated by `reporter` under `key`
 */
export function getReportId(reporter: Reference, key: string): Reference {

	return `${reporter}/${encodeURIComponent(key)}`;

}

/**
 * Identifies an agent reporting on a dataset.
 *
 * @param dataset The identifier of the dataset the agent reports on
 * @param code The code naming the agent within the dataset
 *
 * @returns The identifier of the agent named `code` reporting on `dataset`
 */
export function getReporterId(dataset: Reference, code: string): Reference {

	return resolve(base, `/reporters${new URL(dataset).pathname}${code}`);

}
