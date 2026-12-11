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

import { poitiers } from "@ec2u/data-shared/index.core.js";
import { euroscivoc } from "@ec2u/data-shared/taxonomies/euroscivoc.js";
import { getConceptId } from "@ec2u/data-shared/taxonomies/index.js";
import { type Unit } from "@ec2u/data-shared/units/index.js";
import { type Nullable, opt } from "@grafctory/core";
import { multiple, nonempty } from "@grafctory/core/arrays";
import { immutable } from "@grafctory/core/values";
import { createStore } from "@grafctory/data-store";
import { fetch } from "@grafctory/data-url";
import { type Feed, pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray, toSet } from "@grafctory/flow/sinks";
import { chain, flat, fork, map, peek, tee } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { json, link } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { getLeadId, getPipeId } from "../../../_2/ec2u.js";
import { execute } from "../../../index.core.js";
import {
	type Fragment, isChanged, Lead, Pipe
} from "../../../_2/index.js";
import { pinUnitId } from "../../tools/pin/index.js";


const PipeId = getPipeId("units-poitiers-rnsr");

const DataURL = "https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets"
	+"/fr-esr-structures-recherche-publiques-actives/exports/json"
	+"?where=%22Universit%C3%A9%20de%20Poitiers%22%20in%20tutelles";

/**
 * The least share of the structures with a lead that a scan must list before the leads of unlisted ones are withdrawn.
 */
const Quorum = 0.5;

/**
 * The most structures stated at the same time, bounding the store lookups and model calls in flight.
 */
const Concurrency = 8;

/**
 * The EuroSciVoc fields each scientific domain of the register spans, keyed by the domain as the register words it.
 */
const Domains: Readonly<Record<string, readonly string[]>> = immutable({

	"Biologie, médecine et santé": [
		"803cff73-504b-41ae-9873-1836c76c15d1", // 49 - biological sciences
		"9e8e1abb-1a14-40ef-9658-782092fa5cf6" // 21 - medical and health sciences
	],

	"Chimie": [
		"bce870dd-43f3-4656-8866-d76b0d71f5b8" // 53 - chemical sciences
	],

	"Mathématiques et leurs interactions": [
		"5ac3ab8e-7d50-4091-94e2-0eec71c915db" // 51 - mathematics
	],

	"Physique": [
		"d3b09b78-ac5c-4fc3-b58a-9573daf0e304" // 43 - physical sciences
	],

	"Sciences agronomiques et écologiques": [
		"9b9abbee-82f5-4766-bd4d-feb73cf06573", // 27 - agricultural sciences
		"36734fd7-bed0-4ac6-9445-a35869e83091" // 335 - ecology
	],

	"Sciences de la société": [
		"12c980a5-034f-4cd5-8ce7-fcfe109c675c" // 29 - social sciences
	],

	"Sciences de la terre et de l'univers, espace": [
		"4a8788fc-4172-461c-ae94-40be4f39043f", // 45 - earth and related environmental sciences
		"41d8a14d-6def-402e-b6e5-09d1cd8d3fc4" // 257 - astronomy
	],

	"Sciences et technologies de l'information et de la communication": [
		"e437ed99-4a4e-4fb3-af7e-fae6a2c2a800", // 47 - computer and information sciences
		"325a846e-9c47-4aca-9358-5c8facd2e812" // 73 - electrical, electronic and information engineering
	],

	"Sciences humaines et humanités": [
		"7a2dcf7b-2c20-468a-a81c-76d67c14de31" // 31 - humanities
	],

	"Sciences pour l'ingénieur": [
		"64605fff-1946-4fd4-b021-e2e83b71dcac" // 25 - engineering and technology
	]

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


if ( import.meta.main ) {
	await execute(() => pipe(
		(items(RNSR()))
		(peek(console.log))
		(toSet())
	));
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A research structure as the RNSR export describes it.
 *
 * Its identifier and name are always stated; its other facts may be missing or `null`, but are never malformed.
 */
type Structure = {

	readonly numero_national_de_structure: string

	readonly libelle: string
	readonly sigle?: Nullable<string>

	readonly site_web?: Nullable<string>
	readonly fiche_rnsr?: Nullable<string>

	readonly type_de_structure?: Nullable<string>
	readonly domaine_scientifique?: Nullable<readonly string[]>

	readonly numero_de_structure_parent?: Nullable<readonly string[]>

	readonly prenom_du_responsable?: Nullable<readonly string[]>
	readonly nom_du_responsable?: Nullable<readonly string[]>

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates an ingestion pipeline for the French national register of research structures (RNSR).
 *
 * Retrieves the export of the research structures Poitiers University supervises and keeps one lead per structure,
 * identified by its national structure number. Names and types are stated in French, as the register states
 * them; the acronym, the website and the register record are carried over. Scientific domains are stated as the
 * EuroSciVoc fields they span; a domain missing from the mapping is logged and left out. An export that fails to be
 * retrieved or parsed fails the run, changing no lead at all.
 *
 * @returns A feed of the units needing attention: those whose lead was stated or changed, and those whose lead
 * was withdrawn as the register no longer lists their structure
 */
export function RNSR(): Feed<Reference> {

	const store = service(createStore);

	return pipe(
		(items(DataURL))
		(fetch())
		(flat((json<readonly Structure[]>()))) // trusted source: the export is taken as the register documents it
		(tee(
			insert(),
			remove()
		))
	);


	function insert(): Task<Structure, Reference> {
		return chain(async (feed: Feed<Structure>): Promise<Feed<Reference>> => {

			// the units pinned so far, keyed by structure number: structures are drawn parents first, so a structure
			// finds the promises of the units its parents are pinned to, and links them once they settle

			const pinned = new Map<string, Promise<Reference>>();

			return pipe(
				(items(order(await pipe((items(feed))(toArray())))))
				(fork(Concurrency, flat(map((structure: Structure): Promise<readonly Reference[]> => {

					const statement = state(structure, Promise.all((structure.numero_de_structure_parent ?? [])
						.flatMap(parent => pinned.get(parent) ?? [])
					));

					pinned.set(structure.numero_national_de_structure, statement.then(([unit]) => unit));

					return statement.then(([unit, changed]) => changed ? [unit] : []);

				}))))
			);

		});
	}

	/**
	 * Orders structures parents first, so that every structure follows the structures it is part of.
	 */
	function order(structures: readonly Structure[]): readonly Structure[] {

		const parents = new Map(structures.map(structure => [
			structure.numero_national_de_structure,
			structure.numero_de_structure_parent ?? []
		]));

		const depth = (code: string, path: ReadonlySet<string>): number => path.has(code) ? 0 : Math.max(0,
			...(parents.get(code) ?? []).map(parent => parents.has(parent) ? 1+depth(parent, new Set([...path, code])) : 0)
		);

		return structures
			.map((structure): readonly [Structure, number] => [structure, depth(structure.numero_national_de_structure, new Set())])
			.sort(([, x], [, y]) => x-y)
			.map(([structure]) => structure);

	}

	/**
	 * States the lead of a structure, pinning its unit on first sight.
	 *
	 * @returns A promise resolving to the unit the structure is pinned to, and whether its lead was stated or changed
	 */
	async function state(structure: Structure, parents: Promise<readonly Reference[]>): Promise<readonly [Reference, boolean]> {

		const entry = getLeadId(PipeId, structure.numero_national_de_structure);
		const stated = fragment(structure, await parents);

		const stored = await store.lookup({
			entry,
			shape: Lead,
			model: {
				resource: {},
				fragment: {}
			}
		});

		const unit = stored?.resource ?? await pinUnitId(poitiers.id, stated);

		if ( isChanged(stated, opt(stored?.fragment, JSON.parse)) ) {

			logger.info`stated <${structure.numero_national_de_structure}> ${structure.libelle} as <${unit}>`;

			await store.insert({
				entry,
				shape: Lead,
				state: {
					resource: unit,
					pipe: PipeId,
					authority: "primary",
					fragment: JSON.stringify(stated)
				}
			});

			return [unit, true];

		} else {

			return [unit, false];

		}

	}

	function remove(): Task<Structure, Reference> {
		return chain(async (structures: Feed<Structure>): Promise<readonly Reference[]> => {

			const listed = await pipe(
				(items(structures))
				(map(structure => getLeadId(PipeId, structure.numero_national_de_structure)))
				(toSet())
			);

			const stated = await store.lookup({
				entry: PipeId,
				shape: Pipe,
				model: { leads: { id: {}, resource: {} } }
			});

			const leads = stated?.leads ?? [];
			const unlisted = leads.filter(lead => !listed.has(lead.id));

			if ( listed.size < leads.length*Quorum ) {

				logger.warning`refused withdrawal with <${listed.size}> listed structures for <${leads.length}> leads`;

				return [];

			} else {

				await Promise.all(unlisted.map(async lead => {

					await store.delete({ entry: lead.id, shape: Lead });

					logger.info`withdrawn <${lead.id}> as <${lead.resource}>`;

				}));

				return unlisted.map(lead => lead.resource);

			}

		});
	}


	function fragment({

		numero_national_de_structure,

		libelle,
		sigle,

		site_web,
		fiche_rnsr,

		type_de_structure,
		domaine_scientifique,

		prenom_du_responsable,
		nom_du_responsable

	}: Structure, parents: readonly Reference[]): Fragment<typeof Unit> {

		return immutable({

			identifier: numero_national_de_structure,
			isDefinedBy: opt(fiche_rnsr ?? undefined, fiche => link(fiche, "browsable")),

			prefLabel: { [poitiers.locale]: libelle },
			altLabel: sigle ?? undefined,

			homepage: multiple(opt(site_web ?? undefined, site => link(site, "browsable"))),

			type: opt(type_de_structure ?? undefined, type => ({ [poitiers.locale]: type })),
			subject: (domaine_scientifique ?? []).flatMap(subjects),

			unitOf: parents.length === 0 ? undefined : nonempty(parents)

			// !!! only the IRI of each head is kept and the name is dropped, so no person record can be created for it

			// hasHead: (nom_du_responsable ?? []).flatMap((familyName, index) => opt(forenames[index], givenName =>
			// 	[getPersonId(poitiers.id, familyName.trim(), givenName.trim())], []
			// ))

		});

	}

	function subjects(domain: string): readonly string[] {

		const fields = Domains[domain];

		if ( fields === undefined ) {

			logger.warning`unmapped scientific domain <${domain}>`;

			return [];

		} else {

			return fields.map(field => getConceptId(euroscivoc, field));

		}

	}

}
