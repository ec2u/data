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
import { getPipelineId, Pipeline, pipelines } from "@ec2u/data-shared/pipelines/index.js";
import { euroscivoc } from "@ec2u/data-shared/taxonomies/euroscivoc.js";
import { getConceptId } from "@ec2u/data-shared/taxonomies/index.js";
import { units } from "@ec2u/data-shared/units/index.js";
import { type Nullable, opt } from "@grafctory/core";
import { multiple, nonempty } from "@grafctory/core/arrays";
import { immutable } from "@grafctory/core/values";
import { delta, type Delta, retire, settle, type Tally } from "@grafctory/data-store";
import { fetch } from "@grafctory/data-url";
import { type Feed, pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { flat, fork, map, mix, tee } from "@grafctory/flow/tasks";
import { json, link } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { matches } from "@kxta/mime-json/index.js";
import { getNotes } from "../../../_/notes.js";
import { execute } from "../../../index.core.js";
import { type Fragment, getTakeId, listTakes, lookupTake, Take } from "../../_.js";


/**
 * The RNSR pipeline, stating the research units of Poitiers University.
 */
export const RNSRPipeline: Pipeline = immutable({

	id: getPipelineId("units-poitiers-rnsr"),

	dataset: pipelines.id,
	university: poitiers.id,

	targets: [units.id],

	...await getNotes(import.meta.url),

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const DataURL = "https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets"
	+"/fr-esr-structures-recherche-publiques-actives/exports/json"
	+"?where=%22Universit%C3%A9%20de%20Poitiers%22%20in%20tutelles";

/**
 * The least share of the structures with a stated take that a scan must list before unlisted ones are retracted.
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
	await execute(RNSR);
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
 * Creates the discovery pipeline for the French national register of research structures (RNSR).
 *
 * Retrieves the export of the research structures Poitiers University supervises and records one preferred take per
 * structure, identified by its national structure number, which the take also states as its identity. Names and types
 * are stated in French, as the register states them; the acronym, the website and the register record are carried
 * over. Scientific domains are stated as the EuroSciVoc fields they span; a domain missing from the mapping is logged
 * and left out. Parent structures are named by the identifiers of their own takes, to be resolved to units once takes
 * are resolved. A take the register no longer lists is retracted, keeping its target, so composition removes its unit
 * once no other take states anything about it.
 *
 * Takes are committed one at a time, so a run cut short keeps those already committed and the next run carries on from
 * them; the pipeline itself, as its integration notes describe it, is stored again on every run. An export that fails
 * to be retrieved or parsed fails the run, retracting no take, a failing write costs its take alone, and a scan listing
 * fewer than half the structures with a stated take retracts none, logging a warning.
 *
 * @returns A promise resolving to a tally of the pipeline and of the takes recorded for the first time or again with
 * changed content, retracted as the register no longer lists their structure, or left as they were on a refused write
 *
 * @throws {@link !RangeError RangeError} If the store rejects a take as invalid
 */
export function RNSR(): Promise<Tally> {

	const recorded = new Date().toISOString();

	return pipe(
		(gather())
		(tee(
			insert(),
			remove()
		))
		(mix([delta(RNSRPipeline.id, Pipeline, RNSRPipeline)]))
		(settle())
	);


	function gather(): Feed<Structure> {
		return pipe(
			(items(DataURL))
			(fetch())
			(flat((json<readonly Structure[]>())))
		);
	}

	function insert(): Task<Structure, Delta> {

		return fork(Concurrency, flat(map(async (structure: Structure): Promise<readonly Delta[]> => {

			const take = identify(structure);

			const stated = fragment(structure);
			const stored = await lookupTake(take);

			return stored !== undefined && matches(stated, opt(stored.fragment, JSON.parse)) ? [] : [delta(take, Take, {

				preferred: true,

				...stored,

				id: take,
				recorded,

				fragment: JSON.stringify(stated),
				identity: [getRNSRCode(structure.numero_national_de_structure)],

				source: RNSRPipeline.id

			})];

		})));


		function fragment({

			numero_national_de_structure,

			libelle,
			sigle,

			site_web,
			fiche_rnsr,

			type_de_structure,
			domaine_scientifique,

			numero_de_structure_parent

		}: Structure): Fragment {

			const parents = (numero_de_structure_parent ?? []).map(parent => getTakeId(RNSRPipeline.id, parent));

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

	function remove(): Task<Structure, Delta> {
		return structures => pipe(
			(items(structures))
			(map(identify))
			(retire({ survival: Quorum, existing: pipe((items(listTakes(RNSRPipeline.id)))(flat())) }))
			(flat(map(async (take): Promise<readonly Delta[]> => opt(await lookupTake(take),
				({ fragment, identity, embedding, ...kept }) => [delta(take, Take, { ...kept, recorded })],
				[]
			))))
		);
	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

function identify(structure: Structure): Reference {
	return getTakeId(RNSRPipeline.id, structure.numero_national_de_structure);
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function getRNSRCode(code: string): string {
	return `RNSR/${code.trim().toUpperCase()}`;
}
