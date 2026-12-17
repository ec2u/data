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

import { base, Dataset, EC2U, ec2u, harvested, licenses } from "@ec2u/data-shared";
import { Organization } from "@ec2u/data-shared/organizations/index.js";
import { EuroSciVocConcept } from "@ec2u/data-shared/taxonomies/euroscivoc.js";
import { dcat } from "@ec2u/data-shared/vocabularies/dcat.js";
import { dct } from "@ec2u/data-shared/vocabularies/dct.js";
import { OrgOrganizationalUnit } from "@ec2u/data-shared/vocabularies/org.js";
import { dictionary } from "@grafctory/blue/dictionary";
import { reference } from "@grafctory/blue/reference";
import { multiple, nonempty, optional, resource } from "@grafctory/blue/resource";
import { string, text } from "@grafctory/blue/string";
import { resolve } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import type { Reference } from "@grafctory/qest/state";
import * as uuid from "uuid";


export const units = immutable({

	id: resolve(base, "/units/"),

	dataset: base,

	label: "EC2U Units",

	title: { en: "EC2U Research Units and Facilities" },
	alternative: { en: "EC2U Units" },
	description: { en: harvested("Information about research units and supporting structures at EC2U universities.") },

	publisher: EC2U,

	rights: "Copyright © 2022-2025 EC2U Alliance",
	license: [licenses.CCBYNCND40.id],

	created: "2022-06-24",
	issued: "2022-06-24"

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Units() {
	return resource(Dataset, {

		name: units.alternative,
		description: units.description

	}, {

		resources: multiple(reference(Unit))

	});
}

export function Unit() {
	return resource(Organization, OrgOrganizationalUnit, {

		space: ec2u,
		class: ec2u.Unit,

		name: "EC2U Unit",
		description: "A research unit or supporting structure at an EC2U university."

	}, {

		unitOf: nonempty(reference(Organization)),

		type: optional(dictionary(text(), {

			uniqueLang: true

		}), {

			forward: dct,

			name: "Kind",
			description: dedent`
				The kind of unit in the terms of its own university, as the source states it.

				> [!WARNING]
				> Deviates from DCMI Metadata Terms, where \`type\` values are classes: values are stated as the literal
				> terms of the source, apart from the EC2U types stated by \`classification\`.
			`

		}),

		subject: multiple(reference(EuroSciVocConcept), {

			forward: dct,

			name: "Topics",
			description: dedent`
				Research topics the unit is concerned with.

				Drawn from the [EuroSciVoc](/taxonomies/euroscivoc/) taxonomy.
			`

		}),

		keyword: multiple(text, {

			forward: dcat,

			name: "Keywords",
			description: "Free-text terms characterising the activities of the unit."

		}),

		digest: optional(string, {

			hidden: true,

			forward: ec2u,

			name: "Source Digest",
			description: dedent`
				A unique identification of the content the unit was stated from: a source entry, or the takes composed
				into it.
			`

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Identifies a unit listed by an EC2U university.
 *
 * The same key always names the same unit within a university, so that a listing re-read on a later run restates the
 * units it already stood for, while equal keys listed by different universities never name the same unit.
 *
 * @param university The identifier of the university listing the unit
 * @param key The key the listing names the unit with
 *
 * @returns The identifier of the unit listed under `key` by `university`
 */
export function getUnitId(university: Reference, key: string): Reference {

	return resolve(units.id, uuid.v3(key, uuid.v3(university, uuid.v3.URL)));

}
