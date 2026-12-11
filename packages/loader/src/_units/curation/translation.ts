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

import { getPartner } from "@ec2u/data-shared";
import { type Unit, units } from "@ec2u/data-shared/units/index.js";
import type { Optional } from "@grafctory/core";
import { immutable } from "@grafctory/core/values";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { type Fragment, Report } from "@kxta/sync/pipeline.js";
import { getPipelineId, getReportId, type Pipe } from "../../_2/index.js";
import { translateUnit } from "../tools/translate/index.js";


/**
 * The translation pipeline, stating the English name and description of the units no source names in English.
 */
export const TranslationPipe: Pipe = immutable({

	id: getPipelineId("units-translation"),

	label: "Units › Translation",

	datasets: [units.id]

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Translates the name and description of a unit to English, where no source states them in English.
 *
 * Keeps one derived report per unit, stating the local texts it translated beside their English translation and
 * flagged as generated, so that composition merges the translations at the level of their language tag. The report is
 * redone only when the local texts it was translated from change, and deleted once there is nothing left to translate.
 * A translation that fails leaves the report as it stands, to be tried again on a later build.
 *
 * @param unit The identifier of the unit
 * @param university The identifier of the university whose language the local texts are written in, if known
 * @param stated The unit as composed from its primary and secondary reports
 */
export async function translation(
	unit: Reference, university: Optional<Reference>, stated: Fragment<typeof Unit>
): Promise<void> {

	const store = service(createStore);
	const entry = getReportId(TranslationPipe.id, unit);

	const locale = university === undefined ? undefined : getPartner(university).locale;

	const source = {
		name: locale === undefined || typeof stated.prefLabel !== "object" || stated.prefLabel.en !== undefined
			? undefined
			: stated.prefLabel[locale],
		description: locale === undefined || stated.definition === undefined || stated.definition.en !== undefined
			? undefined
			: stated.definition[locale]
	};

	const held = await store.lookup({ entry, shape: Report, model: { fragment: {} } });
	const kept: Optional<Fragment<typeof Unit>> = held === undefined ? undefined : JSON.parse(held.fragment); // ours

	if ( locale === undefined || source.name === undefined && source.description === undefined ) {

		if ( held !== undefined ) {

			await store.delete({ entry, shape: Report });

			logger.info`withdrawn translation of <${unit}>`;

		}

	} else if (
		kept !== undefined
		&& (typeof kept.prefLabel === "object" ? kept.prefLabel[locale] : undefined) === source.name
		&& kept.definition?.[locale] === source.description
	) {

		logger.debug`kept translation of <${unit}>`;

	} else {

		const translated = await translateUnit(locale, source, TranslationPipe.id);

		if ( translated !== undefined ) {

			const fragment: Fragment<typeof Unit> = {

				generated: true,

				prefLabel: source.name === undefined || translated.name === undefined ? undefined : {
					[locale]: source.name, en: translated.name
				},

				definition: source.description === undefined || translated.description === undefined ? undefined : {
					[locale]: source.description, en: translated.description
				}

			};

			await store.insert({
				entry,
				shape: Report,
				state: {
					resource: unit,
					pipeline: TranslationPipe.id,
					authority: "derived",
					fragment: JSON.stringify(fragment)
				}
			});

			logger.info`translated <${unit}>`;

		}

	}

}
