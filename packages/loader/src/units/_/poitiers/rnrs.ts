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

import { base } from "@ec2u/data-shared";
import { poitiers } from "@ec2u/data-shared/index.core.js";
import { euroscivoc } from "@ec2u/data-shared/taxonomies/euroscivoc.js";
import { getConceptId } from "@ec2u/data-shared/taxonomies/index.js";
import { getUnitId, type Unit } from "@ec2u/data-shared/units/index.js";
import { type Nullable, opt } from "@grafctory/core";
import { multiple, nonempty } from "@grafctory/core/arrays";
import { resolve } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";
import { createStore } from "@grafctory/data-store";
import { fetch } from "@grafctory/data-url";
import { type Feed, pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { each, toSet } from "@grafctory/flow/sinks";
import { chain, flat, map, tee } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { link } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { execute } from "../../../index.core.js";
import { type Fragment, isChanged, Report, Reporter as ReporterShape } from "../index.js";
import { pinUnitId } from "../units.js";


const Reporter = resolve(base, "/reporters/units/poitiers-rnsr");

const DataURL = "https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets"
	+"/fr-esr-structures-recherche-publiques-actives/exports/json"
	+"?where=%22Universit%C3%A9%20de%20Poitiers%22%20in%20tutelles";

/**
 * The least share of the reported structures a scan must list before the reports of unlisted ones are withdrawn.
 */
const WithdrawalQuorum = 0.5;

/**
 * The EuroSciVoc fields each scientific domain of the register spans, keyed by the domain as the register words it.
 */
const Domains: Readonly<Record<string, readonly string[]>> = immutable({

	"Biologie, médecine et santé": [
		"803cff73-504b-41ae-9873-1836c76c15d1", // biological sciences
		"9e8e1abb-1a14-40ef-9658-782092fa5cf6" // medical and health sciences
	],

	"Chimie": [
		"bce870dd-43f3-4656-8866-d76b0d71f5b8" // chemical sciences
	],

	"Mathématiques et leurs interactions": [
		"5ac3ab8e-7d50-4091-94e2-0eec71c915db" // mathematics
	],

	"Physique": [
		"d3b09b78-ac5c-4fc3-b58a-9573daf0e304" // physical sciences
	],

	"Sciences agronomiques et écologiques": [
		"9b9abbee-82f5-4766-bd4d-feb73cf06573", // agricultural sciences
		"36734fd7-bed0-4ac6-9445-a35869e83091" // ecology
	],

	"Sciences de la société": [
		"12c980a5-034f-4cd5-8ce7-fcfe109c675c" // social sciences
	],

	"Sciences de la terre et de l'univers, espace": [
		"4a8788fc-4172-461c-ae94-40be4f39043f", // earth and related environmental sciences
		"41d8a14d-6def-402e-b6e5-09d1cd8d3fc4" // astronomy
	],

	"Sciences et technologies de l'information et de la communication": [
		"e437ed99-4a4e-4fb3-af7e-fae6a2c2a800", // computer and information sciences
		"325a846e-9c47-4aca-9358-5c8facd2e812" // electrical, electronic and information engineering
	],

	"Sciences humaines et humanités": [
		"7a2dcf7b-2c20-468a-a81c-76d67c14de31" // humanities
	],

	"Sciences pour l'ingénieur": [
		"64605fff-1946-4fd4-b021-e2e83b71dcac" // engineering and technology
	]

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


if ( import.meta.main ) {
	await execute(() => pipe(
		(items(RNSR()))
		(each(console.info))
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
 * Creates a discovery agent for the French national register of research structures (RNSR).
 *
 * Retrieves the export of the research structures Poitiers University supervises and keeps one report per structure,
 * identified by its national structure number. Names and types are stated in French, as the register states
 * them; the acronym, the website and the register record are carried over. Scientific domains are stated as the
 * EuroSciVoc fields they span; a domain missing from the mapping is logged and left out. An export that fails to be
 * retrieved fails the run, changing no report at all.
 *
 * @returns A feed of the units needing attention: those whose report was stated or changed, and those whose report
 * was withdrawn as the register no longer lists their structure
 */
export function RNSR(): Feed<Reference> {

	const store = service(createStore);

	return pipe(
		(items(DataURL))
		(fetch())
		(flat(map(structures)))
		(tee(
			insert(),
			remove()
		))
	);


	function insert(): Task<Structure, Reference> {
		return flat(map(async (structure: Structure): Promise<readonly Reference[]> => {

			const entry = entryOf(structure.numero_national_de_structure);
			const state = fragment(structure);

			const stored = await store.lookup({
				entry,
				shape: Report,
				model: {
					resource: {},
					fragment: {}
				}
			});

			const unit = stored?.resource ?? await pinUnitId(poitiers.id, state);

			if ( isChanged(state, opt(stored?.fragment, JSON.parse)) ) {

				await store.insert({
					entry,
					shape: Report,
					state: {
						resource: unit,
						reporter: Reporter,
						authority: "primary",
						fragment: JSON.stringify(state)
					}
				});

				return [unit];

			} else {

				return [];

			}

		}));
	}

	function remove(): Task<Structure, Reference> {
		return chain(async (structures: Feed<Structure>): Promise<readonly Reference[]> => {

			const listed = await pipe(
				(items(structures))
				(map(structure => entryOf(structure.numero_national_de_structure)))
				(toSet())
			);

			const stated = await store.lookup({
				entry: Reporter,
				shape: ReporterShape,
				model: { reports: { id: {}, resource: {} } }
			});

			const reports = stated?.reports ?? [];
			const unlisted = reports.filter(report => !listed.has(report.id));

			if ( listed.size < reports.length*WithdrawalQuorum ) {

				logger.warning`withdrawal refused: <${listed.size}> structures listed against <${reports.length}> reported`;

				return [];

			} else {

				await Promise.all(unlisted.map(report => store.delete({ entry: report.id, shape: Report })));

				return unlisted.map(report => report.resource);

			}

		});
	}


	function entryOf(key: string): string {
		return `${Reporter}/${encodeURIComponent(key)}`;
	}

	async function structures(response: Response): Promise<readonly Structure[]> {

		if ( response.ok ) {

			return response.json(); // trusted source: the export is taken as the register documents it

		} else { // a failed export must never read as an empty register

			throw new Error(`failed RNSR export <${response.status}>`);

		}

	}

	function fragment({

		numero_national_de_structure,

		libelle,
		sigle,

		site_web,
		fiche_rnsr,

		type_de_structure,
		domaine_scientifique,

		numero_de_structure_parent,

		prenom_du_responsable,
		nom_du_responsable

	}: Structure): Fragment<typeof Unit> {

		return immutable({

			identifier: numero_national_de_structure,
			isDefinedBy: opt(fiche_rnsr ?? undefined, fiche => link(fiche, "browsable")),

			prefLabel: { [poitiers.locale]: libelle },
			altLabel: sigle ?? undefined,

			homepage: multiple(opt(site_web ?? undefined, site => link(site, "browsable"))),

			type: opt(type_de_structure ?? undefined, type => ({ [poitiers.locale]: type })),
			subject: (domaine_scientifique ?? []).flatMap(subjects),

			unitOf: opt(numero_de_structure_parent ?? undefined, parents => parents.length === 0 ? undefined
				: nonempty(parents.map(parent => getUnitId(poitiers.id, parent)))
			)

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
