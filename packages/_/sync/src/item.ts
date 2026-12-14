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
 * Any resource may act as a scanner: leads and scans link to it by IRI alone, and are listed from its identifier, so
 * its shape needs no backlinks to them.
 *
 * The model follows the W3C [PROV-O](https://www.w3.org/TR/prov-o/) provenance ontology in structure, though not in
 * vocabulary, so its records map onto PROV terms where provenance has to be exchanged:
 *
 * - **Entities**: a {@link Lead} is a `prov:Entity` attributed to its scanner (`prov:wasAttributedTo`), and so is the
 *   resource composed from the leads describing it
 * - **Activities**: a {@link Scan} and the composition an {@link Item} records are each a `prov:Activity` associated
 *   with the scanner or composer running it (`prov:wasAssociatedWith`), started at `prov:startedAtTime`
 * - **Agents**: scanners and composers are `prov:SoftwareAgent` instances; a record standing for one also stands for
 *   the `prov:Plan` it follows, so the code version that produced a lead is not recorded
 * - **Origins**: a lead taken from a data source corresponds to `prov:hadPrimarySource`, and one derived from leads
 *   already stored to `prov:wasDerivedFrom`; neither origin is recorded, only the scanner stating the lead
 *
 * @module
 */

import { boolean } from "@grafctory/blue/boolean";
import { integer } from "@grafctory/blue/number";
import { reference } from "@grafctory/blue/reference";
import { id, multiple, optional, required, resource, type ResourceShape } from "@grafctory/blue/resource";
import { duration, iri, string, timestamp } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import type { Lazy, Optional } from "@grafctory/core";
import { unique } from "@grafctory/core/arrays";
import { base } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { createStore } from "@grafctory/data-store";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toMap } from "@grafctory/flow/sinks";
import { group } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import type { Reference } from "@grafctory/qest/state";
import { randomUUID } from "node:crypto";
import * as uuid from "uuid";
import { fragment, outcome } from "./item.core.js";


/**
 * The time scans are kept for, so that a month of daily scans shows how a scanner went.
 */
const Retention = 30*24*60*60*1000; // ms


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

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

		}),

		composer: required(reference, {

			forward: base,

			name: "Resource Composer",
			description: "Process composing the resource from its leads."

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
 * Lists the resources due for composition.
 *
 * A resource is due if it has no item, if one of its leads was stated after the start of its last composition, or if
 * it has a different number of leads than its last composition read, as one of them was deleted.
 *
 * @param composer The identifier of the process composing the resources
 * @param scanners The identifiers of the scanners whose leads back the existence of the resources they describe
 *
 * @returns A promise resolving to the identifiers of the resources `composer` is due to compose
 */
export async function listDue(composer: Reference, scanners: readonly Reference[]): Promise<readonly Reference[]> {

	const listed = await service(createStore).lookup({
		virtual: true,
		entry: base.records,
		shape: Records,
		model: {
			leads: { resource: {}, stated: {}, "?scanner": scanners }, // !!! DSL
			items: { resource: {}, composed: {}, leads: {}, "?composer": [composer] } // !!! DSL
		}
	});

	const leads = await pipe(
		(items(listed?.leads ?? []))
		(group(({ resource }) => resource))
		(toMap(([resource]) => resource, ([, own]) => own))
	);

	const kept = new Map((listed?.items ?? []).map(item => [item.resource, item]));

	return unique([...leads.keys(), ...kept.keys()]).filter(resource => {

		const item = kept.get(resource);
		const own = leads.get(resource) ?? [];

		return item === undefined
			|| item.leads !== own.length
			|| own.some(lead => Date.parse(lead.stated) > Date.parse(item.composed));

	});

}

/**
 * Records the composition of a resource on its item.
 *
 * @param composer The identifier of the process composing the resource
 * @param resource The identifier of the composed resource
 * @param composed The UTC timestamp of the start of the composition, so that a lead stated while it ran leaves the
 *   resource due
 * @param leads The number of leads backing the resource the composition read, so that a lead deleted while it ran
 *   leaves the resource due
 */
export async function insertItem(
	composer: Reference, resource: Reference, composed: string, leads: number
): Promise<void> {

	await service(createStore).insert({
		entry: getItemId(resource),
		shape: Item,
		state: { composed, leads, resource, composer }
	});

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
 * Identifies a lead stated by a scanner.
 *
 * The same key always names the same lead of a scanner, so that a source re-read on a later run finds the leads it
 * already stated, while equal keys used by different scanners never name the same lead.
 *
 * @param scanner The identifier of the scanner stating the lead
 * @param key The key the scanner names the described resource with
 *
 * @returns The identifier of the lead stated by `scanner` under `key`
 */
export function getLeadId(scanner: Reference, key: string): Reference {

	return `urn:uuid:${uuid.v3(`${scanner} ${key}`, uuid.v3.URL)}`;

}

/**
 * Lists the leads stated by a scanner.
 *
 * @param scanner The identifier of the scanner
 *
 * @returns A promise resolving to the leads `scanner` states, with the resources they describe
 */
export async function listLeads(scanner: Reference): Promise<readonly Pick<Lead, "id" | "resource">[]> {

	const listed = await service(createStore).lookup({
		virtual: true, // records are listed by no stored directory
		entry: base.records,
		shape: Records,
		model: { leads: { id: {}, resource: {}, "?scanner": [scanner] } } // !!! DSL
	});

	return listed?.leads ?? [];

}

/**
 * Lists the leads describing a resource.
 *
 * @param resource The identifier of the described resource
 *
 * @returns A promise resolving to the leads describing `resource`, with the scanners stating them
 */
export async function describeLeads(
	resource: Reference
): Promise<readonly Pick<Lead, "id" | "scanner" | "authority" | "content">[]> {

	const listed = await service(createStore).lookup({
		virtual: true, // records are listed by no stored directory
		entry: base.records,
		shape: Records,
		model: { leads: { id: {}, scanner: {}, authority: {}, content: {}, "?resource": [resource] } } // !!! DSL
	});

	return listed?.leads ?? [];

}

/**
 * Retrieves a lead.
 *
 * @param lead The identifier of the lead
 *
 * @returns A promise resolving to the resource `lead` describes and its content, if `lead` is stated
 */
export async function lookupLead(lead: Reference): Promise<Optional<Pick<Lead, "resource" | "content">>> {

	return service(createStore).lookup({ entry: lead, shape: Lead, model: { resource: {}, content: {} } });

}

/**
 * States a lead, stamped with the time it is stated.
 *
 * @param lead The identifier of the lead
 * @param state The description of the lead
 */
export async function insertLead(lead: Reference, state: Omit<Lead, "id" | "stated">): Promise<void> {

	await service(createStore).insert({ entry: lead, shape: Lead, state: { ...state, stated: new Date().toISOString() } });

}

/**
 * Removes a lead.
 *
 * @param lead The identifier of the lead
 */
export async function removeLead(lead: Reference): Promise<void> {

	await service(createStore).delete({ entry: lead, shape: Lead });

}


/**
 * Records the start of a scan, deleting the scans of the same scanner past the retention period.
 *
 * @param scanner The identifier of the scanner running the scan
 *
 * @returns A promise resolving to the identifier of the scan
 */
export async function openScan(scanner: Reference): Promise<Reference> {

	const store = service(createStore);

	const now = Date.now();
	const scan = `urn:uuid:${randomUUID()}`;

	const listed = await store.lookup({
		virtual: true, // records are listed by no stored directory
		entry: base.records,
		shape: Records,
		model: { scans: { id: {}, started: {}, "?scanner": [scanner] } } // !!! DSL
	});

	await Promise.all((listed?.scans ?? [])
		.filter(({ started }) => Date.parse(started) < now-Retention)
		.map(({ id }) => store.delete({ entry: id, shape: Scan }))
	);

	await store.insert({ entry: scan, shape: Scan, state: { scanner, started: new Date(now).toISOString() } });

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
 * Listing of the leads, scans and items, never stored, so that they can be read together through virtual lookups.
 */
function Records() {
	return resource({

		name: "Sync Records",
		description: "Leads, scans and items kept to track the resources composed from data sources."

	}, {

		id: id(),

		leads: multiple(reference(Lead)),
		scans: multiple(reference(Scan)),
		items: multiple(reference(Item))

	});
}


/**
 * Identifies the item of a resource, so that each composition replaces the record of the one before.
 */
function getItemId(resource: Reference): Reference {

	return `urn:uuid:${uuid.v3(resource, uuid.v3.URL)}`;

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
