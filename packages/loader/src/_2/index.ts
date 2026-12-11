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

import { integer } from "@grafctory/blue/number";
import { reference } from "@grafctory/blue/reference";
import { id, multiple, optional, required, resource, type ResourceShape } from "@grafctory/blue/resource";
import { duration, iri, markdown, string, text, timestamp } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import type { Reference } from "@grafctory/qest/state";
import type { Lazy, Optional, Value } from "@grafctory/core";
import { base } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { digest } from "@grafctory/mime-json";
import { content, outcome, timeline } from "./page.core.js";


/**
 * Pipeline ingesting a data source, with the leads it states and its recent executions.
 */
export type Pipe = State<typeof Pipe>

/**
 * Single execution of an ingestion pipeline, with its outcome.
 */
export type Execution = State<typeof Execution>

/**
 * Build of a resource from its leads, as last made.
 */
export type Build = State<typeof Build>

/**
 * Partial description of a resource, as stated by a single data source.
 */
export type Lead = State<typeof Lead>

/**
 * Web page as last checked.
 *
 * Carries the outcome of the last request and the snapshot of the last successful one, kept while the page fails.
 */
export type Page = State<typeof Page>


/**
 * A change a pipeline made to its leads, naming the resource the lead describes.
 */
export type Change = {

	readonly resource: Reference
	readonly change: "created" | "updated" | "deleted"

}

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
	return resource({

		name: "Ingestion Pipeline",
		description: "Pipeline ingesting a data source into partial descriptions of resources."

	}, {

		id: id(),


		name: optional(text, {

			name: "Pipeline Name",
			description: dedent`
				Name of the pipeline.
			`

		}),

		description: optional(markdown, {

			name: "Pipeline Description",
			description: dedent`
				Integration notes of the pipeline, detailing the sources it reads and its change log.
			`

		}),


		leads: multiple(reference(Lead), {

			foreign: true,
			forward: base.lead,

			name: "Source Leads",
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
 * An execution is recorded as it starts, so one with no status was still running or was stopped before it could
 * record its outcome.
 */
export function Execution() {
	return resource({

		name: "Pipeline Execution",
		description: "Single execution of an ingestion pipeline, with its outcome."

	}, {

		id: id(),


		pipe: required(reference(Pipe), {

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

			name: "Resources with Created Leads",
			description: "Resources described by the leads the execution stated for the first time."

		}),

		updated: multiple(iri, {

			name: "Resources with Updated Leads",
			description: "Resources described by the leads the execution stated again with changed content."

		}),

		deleted: multiple(iri, {

			name: "Resources with Deleted Leads",
			description: "Resources described by the leads the execution deleted."

		})

	});
}

/**
 * Build of a resource from its leads, as last made.
 *
 * A resource is due for a new build while an execution changed one of its leads after its last build; the build is
 * recorded apart from the resource and its leads, so that pipelines and builds never write the same record.
 */
export function Build() {
	return resource({

		name: "Resource Build",
		description: "Build of a resource from its leads, as last made."

	}, {

		id: id(),


		built: required(timestamp(), {

			name: "Build Time",
			description: "UTC timestamp of the start of the last build of the resource."

		}),


		resource: required(iri, {

			name: "Built Resource",
			description: "Resource built from its leads."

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

			forward: base,
			reverse: base.lead,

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
 * Web page shape.
 *
 * A page is identified by its URL and shared by every reader. It records facts, not policy: each caller decides
 * whether a page is due for a new check, and reads the snapshot in its own terms, as what counts as the content of a
 * page and as noise depends on the reader.
 */
export function Page() {
	return resource({

		class: base.Page,

		name: "Web Page",
		description: "Web page retrieved from a remote source.",

		validators: [
			timeline,
			outcome,
			content
		]

	}, {

		id: id(),


		url: required(iri, {

			name: "Address",
			description: "Web address the page is requested at."

		}),

		location: optional(iri, {

			name: "Served Address",
			description: "Web address the page was last served from, after redirects."

		}),


		checked: optional(timestamp(), {

			name: "Last Checked",
			description: "UTC timestamp of the last request for the page."

		}),

		fetched: optional(timestamp(), {

			name: "Last Fetched",
			description: "UTC timestamp of the last successful request for the page."

		}),

		changed: optional(timestamp(), {

			name: "Last Changed",
			description: "UTC timestamp of the last request finding the page snapshot changed."

		}),


		status: required(integer({

			minInclusive: 0,
			maxInclusive: 599

		}), {

			name: "HTTP Status",
			description: "HTTP status code of the last request."

		}),

		error: optional(text, {

			name: "Failure Cause",
			description: "Cause of the last request failing."

		}),

		snapshot: optional(string, {

			name: "Page Snapshot",
			description: "HTML of the page, as last served."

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
