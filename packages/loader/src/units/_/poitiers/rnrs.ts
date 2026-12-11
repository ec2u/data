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
import { getPersonId } from "@ec2u/data-shared/persons/index.js";
import { getUnitId } from "@ec2u/data-shared/units/index.js";
import { type Nullable, opt, type Optional } from "@grafctory/core";
import { multiple, nonempty } from "@grafctory/core/arrays";
import { immutable } from "@grafctory/core/values";
import { fetch } from "@grafctory/data-url";
import { type Feed, pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { flat, map } from "@grafctory/flow/tasks";
import { reject } from "@grafctory/http/reject";
import { execute } from "../../../index.core.js";
import { Poitiers } from "../../pipes/poitiers.js";
import type { UnitFragment } from "../index.js";
import { each } from "@grafctory/flow/sinks";


const DataURL ="https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets"
	+"/fr-esr-structures-recherche-publiques-actives/exports/json"
	+"?where=%22Universit%C3%A9%20de%20Poitiers%22%20in%20tutelles";


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

if ( import.meta.main ) {
	await execute(() => pipe(
		(items(RNSR()))
		(each(console.log))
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
 * Retrieves the export of the research structures Poitiers University supervises and states one unit fragment per
 * structure, identified by its national structure number. Names and types are stated in French, as the register states
 * them; the acronym, the website and the register record are carried over. An export that fails to be retrieved yields
 * no fragments at all.
 *
 * @returns A feed of unit fragments, one per structure
 */
export function RNSR(): Feed<UnitFragment> {

	const { locale } = poitiers;

	return pipe(
		(items(DataURL))
		(fetch(reject()))
		(flat(map(structures)))
		(map(fragment))
	);


	async function structures(response: Response): Promise<readonly Structure[]> {
		return response.json(); // trusted source: the export is taken as the register documents it
	}

	function fragment({

		numero_national_de_structure,

		libelle,
		sigle,

		site_web,
		fiche_rnsr,

		type_de_structure,

		numero_de_structure_parent,

		prenom_du_responsable,
		nom_du_responsable

	}: Structure): UnitFragment {

		// !!! scientific domains (domaine_scientifique) as classification cues

		const forenames = prenom_du_responsable ?? [];

		return immutable({

			identifier: numero_national_de_structure,
			isDefinedBy: url(fiche_rnsr),

			prefLabel: { [locale]: libelle },
			altLabel: sigle ?? undefined,

			homepage: [url(site_web)].flatMap(multiple),

			type: opt(type_de_structure ?? undefined, type => ({ [locale]: type })),

			unitOf: opt(numero_de_structure_parent ?? undefined, parents => parents.length === 0 ? undefined
				: nonempty(parents.map(parent => getUnitId(poitiers.id, parent)))
			),

			// !!! only the IRI of each head is kept and the name is dropped, so no person record can be created for it

			// hasHead: (nom_du_responsable ?? []).flatMap((familyName, index) => opt(forenames[index], givenName =>
			// 	[getPersonId(poitiers.id, familyName.trim(), givenName.trim())], []
			// ))

		});

	}


	function url(value: Nullable<string>): Optional<string> {
		return opt(value ?? undefined, value => URL.canParse(value) ? opt(new URL(value), ({ protocol, href }) =>
			protocol === "http:" || protocol === "https:" ? href : undefined
		) : undefined);
	}

}
