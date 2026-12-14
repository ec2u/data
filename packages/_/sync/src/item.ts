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
 * rather than resources themselves. A separate merge composes every resource from the leads describing it, so several
 * sources describe the same resource without coordinating. Each lead names the scanner stating it and the time it was
 * last stated, and the merge of a resource is flagged as due when one of its leads is deleted, so a resource is merged
 * again only once one of its leads changed.
 *
 * Any resource may act as a scanner: leads and scans link to it by IRI alone. To navigate from the scanner, its shape
 * declares read-only backlinks to its leads (`foreign`, `captive`, `forward: base.lead`) and scans (`foreign`,
 * `captive`, `forward: base.scan`).
 *
 * @module
 */

import { boolean } from "@grafctory/blue/boolean";
import { integer } from "@grafctory/blue/number";
import { reference } from "@grafctory/blue/reference";
import { id, optional, required, resource, type ResourceShape } from "@grafctory/blue/resource";
import { duration, iri, string, timestamp } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import type { Lazy } from "@grafctory/core";
import { base } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import type { Reference } from "@grafctory/qest/state";
import { fragment, outcome } from "./item.core.js";


/**
 * Last merge of the leads describing a resource into a single published description.
 */
export type Item = State<typeof Item>

/**
 * Partial description of a resource, taken from a single data source.
 */
export type Lead = State<typeof Lead>

/**
 * Single scan of a data source by a scanner, with the number of leads it changed and its outcome.
 */
export type Scan = State<typeof Scan>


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
 * Change made to a lead by the scanner stating it.
 *
 * Scanners yield one change for each lead they create, update or delete, and the running {@link Scan} counts it. A
 * lead stated again with the same content yields no change, so the resources it describes are not merged again on its
 * account.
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
 * Last merge of the leads describing a resource into a single published description.
 *
 * A resource is due for a new merge when one of its leads was stated after the start of its last merge, or when the
 * merge is flagged as due because one of its leads was deleted. Merges are recorded apart from the resource they
 * merge, so that nothing of them is published.
 */
export function Item() {
	return resource({

		class: base.Merge,

		name: "Resource Merge",
		description: "Last merge of the leads describing a resource into a single published description."

	}, {

		id: id(),

		merged: required(timestamp(), {

			name: "Merge Time",
			description: "UTC timestamp of the start of the last merge of the resource."

		}),


		due: optional(boolean, {

			name: "Merge Due",
			description: "Whether a lead on the resource was deleted after the start of its last merge."

		}),


		resource: required(iri, {

			name: "Merged Resource",
			description: "Resource merged from its leads."

		})

	});
}

/**
 * Partial description of a resource, taken from a single data source.
 *
 * A resource is composed from all the leads describing it. The lead keeps its {@link Fragment} as opaque JSON, so
 * one lead shape serves every kind of resource, and only the scanner stating a lead can read its content.
 */
export function Lead() {
	return resource({

		class: base.Lead,

		name: "Resource Lead",
		description: "Partial description of a resource, taken from a single data source.",

		validators: [
			fragment
		]

	}, {

		id: id(),

		stated: required(timestamp(), {

			name: "Statement Time",
			description: "UTC timestamp of the last change to the content of the lead."

		}),


		authority: optional(boolean, {

			name: "Authoritative Lead",
			description: dedent`
				Whether the lead is taken from an official record of the resource, as kept by its owner or by a public body.

				Where leads on the same resource state the same fact, an authoritative lead prevails over the others.
			`

		}),

		generated: optional(boolean, {

			name: "AI-Generated Lead",
			description: dedent`
				Whether the lead was wholly or partially generated by AI tools.
			`

		}),


		content: required(string, {

			name: "JSON Fragment",
			description: "Partial description of the resource the lead describes, serialised as JSON."

		}),


		resource: required(reference, {

			name: "Described Resource",
			description: "Resource the lead describes."

		}),

		scanner: required(reference, {

			forward: base,
			reverse: base.lead,

			name: "Source Scanner",
			description: "Scanner stating the lead."

		})

	});
}

/**
 * Single scan of a data source by a scanner, with the number of leads it changed and its outcome.
 *
 * A scan is recorded as soon as it starts. A scan with no status was either still running when read, or
 * was stopped before it could record its outcome, as when the process running it was shut down.
 */
export function Scan() {
	return resource({

		class: base.Scan,

		name: "Source Scan",
		description: "Single scan of a data source by a scanner, with the number of leads it changed and its outcome.",

		validators: [
			outcome
		]

	}, {

		id: id(),


		started: required(timestamp(), {

			name: "Start Time",
			description: "UTC timestamp of the start of the scan."

		}),

		elapsed: optional(duration(), {

			name: "Elapsed Time",
			description: "Time taken by the scan."

		}),


		status: optional(string("success", "timeout", "failure"), {

			name: "Scan Status",
			description: dedent`
				Outcome of the scan, absent while it runs.

				- \`success\`: the scan ran to the end of its data source
				- \`timeout\`: the scan was stopped at its deadline
				- \`failure\`: the scan was stopped by an error
			`

		}),


		created: optional(integer({ minInclusive: 0 }), {

			name: "Created Leads",
			description: "Number of leads the scan stated for the first time."

		}),

		updated: optional(integer({ minInclusive: 0 }), {

			name: "Updated Leads",
			description: "Number of leads the scan stated again with changed content."

		}),

		deleted: optional(integer({ minInclusive: 0 }), {

			name: "Deleted Leads",
			description: "Number of leads the scan deleted."

		}),


		scanner: required(reference(), {

			forward: base,
			reverse: base.scan,

			name: "Source Scanner",
			description: "Scanner running the scan."

		})

	});
}
