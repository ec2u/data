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
 * Ingestion pipeline model.
 *
 * Describes data sources as pipelines that state partial descriptions of resources, rather than resources themselves.
 * Each pipeline owns its reports and the record of its executions. A separate build step then composes every resource
 * from the reports referencing it. Pipelines and builds write disjoint records, so several pipelines can feed the same
 * resource without coordinating, and a resource is rebuilt only once one of its reports changed.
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
 * Automated process ingesting a data source, with the reports it states and its recent executions.
 */
export type Pipeline = State<typeof Pipeline>

/**
 * Single execution of an ingestion pipeline, with its outcome.
 */
export type Execution = State<typeof Execution>

/**
 * Partial description of a resource, as stated by a single data source.
 */
export type Report = State<typeof Report>

/**
 * Resource as a single data source describes it.
 *
 * Holds whatever members of the published resource the source states, none of them required. Only the resource
 * composed from all the fragments describing it is checked against the shape of the published resource.
 *
 * @typeParam S The shape of the published resource
 */
export type Fragment<S extends Lazy<ResourceShape>> = Partial<State<S>>


/**
 * Build of a resource from its reports, as last made.
 */
export type Build = State<typeof Build>

/**
 * Change a pipeline made to one of its reports.
 *
 * Pipelines yield one change for each report they create, update or delete. The running {@link Execution} records it,
 * and the resource the report describes becomes due for a new {@link Build}. A report stated again with the same
 * content yields no change, so the resources it describes are not built again on its account.
 */
export type Change = {

	/**
	 * The resource described by the changed report.
	 */
	readonly resource: Reference

	/**
	 * The kind of change made to the report.
	 */
	readonly change: "created" | "updated" | "deleted"

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Automated process ingesting a data source into reports on resources.
 */
export function Pipeline() {
	return resource({

		name: "Ingestion Pipeline",
		description: "Automated process ingesting a data source into reports on resources."

	}, {

		id: id(),


		reports: multiple(reference(Report), {

			foreign: true,
			forward: base.report,

			name: "Source Reports",
			description: "Partial descriptions of resources taken from the ingested data source."

		}),

		executions: multiple(reference(Execution), {

			foreign: true,
			captive: true,

			forward: base.execution,

			name: "Pipeline Executions",
			description: "Executions of the pipeline over the retention period, each with its outcome."

		})

	});
}

/**
 * Single execution of an ingestion pipeline, with its outcome.
 *
 * An execution is recorded as soon as it starts. An execution with no status was either still running when read, or
 * was stopped before it could record its outcome, as when the process running it was shut down.
 */
export function Execution() {
	return resource({

		name: "Pipeline Execution",
		description: "Single execution of an ingestion pipeline, with its outcome."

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

			name: "Resources with Created Reports",
			description: "Resources described by the reports the execution stated for the first time."

		}),

		updated: multiple(iri, {

			name: "Resources with Updated Reports",
			description: "Resources described by the reports the execution stated again with changed content."

		}),

		deleted: multiple(iri, {

			name: "Resources with Deleted Reports",
			description: "Resources described by the reports the execution deleted."

		})

	});
}

/**
 * Partial description of a resource, as stated by a single data source.
 *
 * A resource is composed from all the reports referencing it. The report keeps its {@link Fragment} as opaque JSON, so
 * one report shape serves every kind of resource, and only the pipeline stating a report can read its fragment.
 */
export function Report() {
	return resource({

		name: "Source Report",
		description: "Partial description of a resource, as stated by a single data source."

	}, {

		id: id(),


		resource: required(iri, {

			name: "Described Resource",
			description: "Resource the description applies to."

		}),

		pipeline: required(reference(Pipeline), {

			forward: base,
			reverse: base.report,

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

/**
 * Build of a resource from its reports, as last made.
 *
 * A resource is due for a new build when an execution changed one of its reports after its last build. Builds are
 * recorded apart from the resource and its reports, so pipelines and builds never write the same record.
 */
export function Build() {
	return resource({

		name: "Resource Build",
		description: "Build of a resource from its reports, as last made."

	}, {

		id: id(),


		built: required(timestamp(), {

			name: "Build Time",
			description: "UTC timestamp of the start of the last build of the resource."

		}),


		resource: required(iri, {

			name: "Built Resource",
			description: "Resource built from its reports."

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Checks whether a value changed since it was last stated.
 *
 * Tells a pipeline whether a report it is about to state again is a {@link Change}. Values are compared by content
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
