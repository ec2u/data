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
 * sources describe the same resource without coordinating. Each lead names the scanner stating it, and each scan of a
 * scanner records the leads it changed, so a resource is rebuilt only once one of its leads changed.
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
 * Automated process scanning a data source into leads.
 */
export type Scanner = State<typeof Scanner>

/**
 * Single scan of a data source by a scanner, with the leads it changed and its outcome.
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
 * Build of a resource from its leads, as last made.
 */
export type Build = State<typeof Build>

/**
 * Change made to a lead by the scanner stating it.
 *
 * Scanners yield one change for each lead they create, update or delete. The running {@link Scan} records it,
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
 * one lead shape serves every kind of resource, and only the scanner stating a lead can read its fragment.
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

		scanner: required(reference(Scanner), {

			forward: base,
			reverse: base.lead,

			name: "Lead Scanner",
			description: "Scanner stating the lead."

		}),

		authority: required(string("refined", "primary", "secondary", "derived"), {

			name: "Lead Authority",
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
 * Automated process scanning a data source into leads.
 *
 * Names the resource every {@link Lead} and {@link Scan} links to. It declares no members, not even an identifier,
 * and never will, so shapes extending it keep the identifier their own base declares, whatever its name.
 *
 * To navigate from the scanner, extending shapes declare read-only backlinks of their own to its leads
 * (`foreign`, `forward: base.lead`) and scans (`foreign`, `captive`, `forward: base.scan`).
 */
export function Scanner() {
	return resource({

		name: "Lead Scanner",
		description: "Automated process scanning a data source into leads."

	}, {});
}

/**
 * Single scan of a data source by a scanner, with the leads it changed and its outcome.
 *
 * A scan is recorded as soon as it starts. A scan with no status was either still running when read, or
 * was stopped before it could record its outcome, as when the process running it was shut down.
 */
export function Scan() {
	return resource({

		name: "Lead Scan",
		description: "Single scan of a data source by a scanner, with the leads it changed and its outcome."

	}, {

		id: id(),


		scanner: required(reference(Scanner), {

			forward: base,
			reverse: base.scan,

			name: "Lead Scanner",
			description: "Scanner running the scan."

		}),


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


		created: multiple(iri, {

			name: "Created Leads",
			description: "Resources described by the leads the scan stated for the first time."

		}),

		updated: multiple(iri, {

			name: "Updated Leads",
			description: "Resources described by the leads the scan stated again with changed content."

		}),

		deleted: multiple(iri, {

			name: "Deleted Leads",
			description: "Resources described by the leads the scan deleted."

		})

	});
}

/**
 * Build of a resource from its leads, as last made.
 *
 * A resource is due for a new build when a scan changed one of its leads after its last build. Builds are
 * recorded apart from the resource and its leads, so scanners and builds never write the same record.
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


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Checks whether a value changed since it was last stated.
 *
 * Tells a scanner whether a lead it is about to state again is a {@link Change}. Values are compared by content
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
