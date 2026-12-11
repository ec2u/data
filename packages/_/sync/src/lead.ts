/*
 * Copyright © 2026 Metreeca srl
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

/**
 * Resource lead model.
 *
 * Describes what data sources state about resources as leads: partial descriptions, each taken from a single source,
 * rather than resources themselves. A separate build composes every resource from the leads describing it, so several
 * sources describe the same resource without coordinating. Each lead names the pipeline stating it, and each execution
 * of a pipeline records the leads it changed, so a resource is rebuilt only once one of its leads changed.
 *
 * @module
 */

import { reference } from "@grafctory/blue/reference";
import { id, multiple, optional, required, resource, type ResourceShape } from "@grafctory/blue/resource";
import { duration, iri, string, timestamp } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import type { Lazy, Optional, Value } from "@grafctory/core";
import { base } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { digest } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";


/**
 * Partial description of a resource, taken from a single data source.
 */
export type Lead = State<typeof Lead>

/**
 * Automated process stating the leads taken from a data source.
 */
export type Pipeline = State<typeof Pipeline>

/**
 * Single execution of an ingestion pipeline, with the leads it changed and its outcome.
 */
export type Execution = State<typeof Execution>

/**
 * Resource as a single lead describes it.
 *
 * Holds whatever members of the published resource the lead states, none of them required. Only the resource composed
 * from all the leads describing it is checked against the shape of the published resource.
 *
 * @typeParam S The shape of the published resource
 */
export type Fragment<S extends Lazy<ResourceShape>> = Partial<State<S>>


/**
 * Composition of a resource from its leads, as last made.
 */
export type Build = State<typeof Build>

/**
 * Change made to a lead by the pipeline stating it.
 *
 * Pipelines yield one change for each lead they create, update or delete. The running {@link Execution} records it,
 * and the resource the lead describes becomes due for a new {@link Build}. A lead stated again with the same
 * content yields no change, so the resources it describes are not built again on its account.
 */
export type Change = {

	/**
	 * The resource described by the changed lead.
	 */
	readonly resource: Reference

	/**
	 * The kind of change made to the lead.
	 */
	readonly change: "created" | "updated" | "deleted"

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Partial description of a resource, taken from a single data source.
 *
 * A resource is composed from all the leads describing it. The lead keeps its {@link Fragment} as opaque JSON, so
 * one lead shape serves every kind of resource, and only the pipeline stating a lead can read its fragment.
 */
export function Lead() {
	return resource({

		name: "Resource Lead",
		description: "Partial description of a resource, taken from a single data source."

	}, {

		id: id(),

		resource: required(iri, {

			name: "Described Resource",
			description: "Resource the lead describes."

		}),

		pipeline: required(reference(Pipeline), {

			forward: base,
			reverse: base.lead,

			name: "Ingestion Pipeline",
			description: "Pipeline stating the lead."

		}),

		authority: required(string("refined", "primary", "secondary", "derived"), {

			name: "Source Authority",
			description: dedent`
				Standing of the facts the lead states.

				Where leads on the same resource state the same fact, the one ranked highest below prevails:

				1. \`refined\`: corrected or normalised from facts other leads on the resource state
				2. \`primary\`: taken from an official record of the resource, as kept by its owner or by a public body
				3. \`secondary\`: taken from a source describing the resource without being an official record of it
				4. \`derived\`: produced from facts other leads on the resource state
			`

		}),

		fragment: required(string, {

			name: "Partial Resource",
			description: "Resource members the lead states, serialised as JSON."

		})

	});
}

/**
 * Automated process stating the leads taken from a data source.
 *
 * Names the resource every {@link Lead} and {@link Execution} links to, and states nothing of its own. Shapes
 * extending it state the identifier and description of the pipeline and, to navigate from it, read-only backlinks to
 * its leads (`foreign`, `forward: base.lead`) and executions (`foreign`, `captive`, `forward: base.execution`).
 */
export function Pipeline() {
	return resource({

		name: "Ingestion Pipeline",
		description: "Automated process stating the leads taken from a data source."

	}, {});
}

/**
 * Single execution of an ingestion pipeline, with the leads it changed and its outcome.
 *
 * An execution is recorded as soon as it starts. An execution with no status was either still running when read, or
 * was stopped before it could record its outcome, as when the process running it was shut down.
 */
export function Execution() {
	return resource({

		name: "Pipeline Execution",
		description: "Single execution of an ingestion pipeline, with the leads it changed and its outcome."

	}, {

		id: id(),


		pipeline: required(reference(Pipeline), {

			forward: base,
			reverse: base.execution,

			name: "Ingestion Pipeline",
			description: "Pipeline the execution runs."

		}),


		started: required(timestamp(), {

			name: "Start Time",
			description: "UTC timestamp of the start of the execution."

		}),

		elapsed: optional(duration(), {

			name: "Elapsed Time",
			description: "Time taken by the execution."

		}),


		status: optional(string("success", "timeout", "failure"), {

			name: "Execution Status",
			description: dedent`
				Outcome of the execution, absent while it runs.

				- \`success\`: the execution ran to the end of its data source
				- \`timeout\`: the execution was stopped at its deadline
				- \`failure\`: the execution was stopped by an error
			`

		}),


		created: multiple(iri, {

			name: "Created Leads",
			description: "Resources described by the leads the execution stated for the first time."

		}),

		updated: multiple(iri, {

			name: "Updated Leads",
			description: "Resources described by the leads the execution stated again with changed content."

		}),

		deleted: multiple(iri, {

			name: "Deleted Leads",
			description: "Resources described by the leads the execution deleted."

		})

	});
}

/**
 * Composition of a resource from its leads, as last made.
 *
 * A resource is due for a new build when an execution changed one of its leads after its last build. Builds are
 * recorded apart from the resource and its leads, so pipelines and builds never write the same record.
 */
export function Build() {
	return resource({

		name: "Resource Build",
		description: "Composition of a resource from its leads, as last made."

	}, {

		id: id(),


		built: required(timestamp(), {

			name: "Build Time",
			description: "UTC timestamp of the start of the last build of the resource."

		}),


		resource: required(iri, {

			name: "Built Resource",
			description: "Resource composed from its leads."

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Checks whether a value changed since it was last stated.
 *
 * Tells a pipeline whether a lead it is about to state again is a {@link Change}. Values are compared by content
 * rather than serialisation: object members in another order match, while array items in another order differ.
 *
 * @param pending The value waiting to replace the current one
 * @param current The value as held so far, if any
 *
 * @returns true if `current` is missing or differs in content from `pending`; false otherwise
 */
export function isChanged(pending: Value, current: Optional<Value>): boolean {

	return current === undefined || digest(current) !== digest(pending);

}
