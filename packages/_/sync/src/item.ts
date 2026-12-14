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
 * rather than resources themselves. Every resource is composed from the leads describing it, so several sources
 * describe the same resource without coordinating, and each composed resource is tracked by an item, so it is composed
 * again only once one of its leads was stated or deleted.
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
import type { Lazy, Optional } from "@grafctory/core";
import { base } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import type { Reference } from "@grafctory/qest/state";
import { uuid } from "@kxta/core/uuid.js";
import { randomUUID } from "node:crypto";
import { fragment, outcome } from "./item.core.js";


/**
 * Bookkeeping record of a resource composed from the leads describing it.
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
 * lead stated again with the same content yields no change.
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
 * Bookkeeping record of a resource composed from the leads describing it.
 *
 * Items are kept apart from the resources they track, so that nothing of them is published.
 */
export function Item() {
	return resource({

		class: base.Item,

		name: "Resource Item",
		description: "Bookkeeping record of a resource composed from the leads describing it."

	}, {

		id: id(),

		composed: required(timestamp(), {

			name: "Composition Time",
			description: "UTC timestamp of the start of the last composition of the resource."

		}),


		leads: required(integer({ minInclusive: 0 }), {

			name: "Composed Leads",
			description: "Number of leads on the resource read by its last composition."

		}),


		resource: required(iri, {

			name: "Tracked Resource",
			description: "Resource composed from its leads."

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


		scanner: required(reference, {

			forward: base,
			reverse: base.scan,

			name: "Source Scanner",
			description: "Scanner running the scan."

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Checks whether a resource is due for composition.
 *
 * A resource is due if it has no item, if one of its leads was stated after the start of its last composition, or if
 * it has a different number of leads than its last composition read, as one of them was deleted.
 *
 * @param item The item of the resource, if any
 * @param leads The leads backing the existence of the resource
 *
 * @returns `true` if the resource is due for composition; `false` otherwise
 */
export function isDue(
	item: Optional<Pick<Item, "composed" | "leads">>, leads: readonly Pick<Lead, "stated">[]
): boolean {

	return item === undefined
		|| item.leads !== leads.length
		|| leads.some(lead => Date.parse(lead.stated) > Date.parse(item.composed));

}


/**
 * Retrieves the item of a resource.
 *
 * @param resource The identifier of the tracked resource
 *
 * @returns A promise resolving to the item of `resource`, if any
 */
export async function lookupItem(resource: Reference): Promise<Optional<Pick<Item, "composed" | "leads">>> {

	return service(createStore).lookup({ entry: getItemId(resource), shape: Item, model: { composed: {}, leads: {} } });

}

/**
 * Records the composition of a resource on its item.
 *
 * @param resource The identifier of the composed resource
 * @param composed The UTC timestamp of the start of the composition, so that a lead stated while it ran leaves the
 *   resource due
 * @param leads The number of leads backing the resource the composition read, so that a lead deleted while it ran
 *   leaves the resource due
 */
export async function insertItem(resource: Reference, composed: string, leads: number): Promise<void> {

	await service(createStore).insert({ entry: getItemId(resource), shape: Item, state: { composed, leads, resource } });

}

/**
 * Removes the item of a resource.
 *
 * @param resource The identifier of the resource whose item is removed
 */
export async function removeItem(resource: Reference): Promise<void> {

	await service(createStore).delete({ entry: getItemId(resource), shape: Item });

}


/**
 * Records the start of a scan.
 *
 * @param scanner The identifier of the scanner running the scan
 *
 * @returns A promise resolving to the identifier of the scan
 */
export async function openScan(scanner: Reference): Promise<Reference> {

	const scan = `urn:uuid:${randomUUID()}`;

	await service(createStore).insert({
		entry: scan,
		shape: Scan,
		state: { scanner, started: new Date().toISOString() }
	});

	return scan;

}

/**
 * Counts a change a scan made to the leads of its scanner.
 *
 * @param scan The identifier of the scan
 * @param change The kind of change made to a lead
 *
 * @throws Error If the scan is not recorded
 */
export async function countChange(scan: Reference, change: Change["change"]): Promise<void> {

	const stated = await ledger(scan);

	await service(createStore).insert({
		entry: scan,
		shape: Scan,
		state: { ...stated, [change]: (stated[change] ?? 0)+1 }
	});

}

/**
 * Records the end of a scan, with the time it took and its outcome.
 *
 * @param scan The identifier of the scan
 * @param status The outcome of the scan
 *
 * @throws Error If the scan is not recorded
 */
export async function closeScan(scan: Reference, status: NonNullable<Scan["status"]>): Promise<void> {

	const stated = await ledger(scan);

	await service(createStore).insert({
		entry: scan,
		shape: Scan,
		state: {
			...stated,
			elapsed: `PT${((Date.now()-Date.parse(stated.started))/1000).toFixed(3)}S`,
			status
		}
	});

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Identifies the item of a resource, so that each composition replaces the record of the one before.
 */
function getItemId(resource: Reference): Reference {

	return `urn:uuid:${uuid(resource)}`;

}

/**
 * Reads the record of a scan, as stated so far.
 *
 * @throws Error If the scan is not recorded
 */
async function ledger(scan: Reference) {

	const stated = await service(createStore).lookup({
		entry: scan,
		shape: Scan,
		model: { scanner: {}, started: {}, created: {}, updated: {}, deleted: {} }
	});

	if ( stated === undefined ) {

		throw new Error(`missing scan <${scan}>`);

	} else {

		return stated;

	}

}
