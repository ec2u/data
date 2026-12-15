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
import { getPipelineId, Pipeline, pipelines } from "@ec2u/data-shared/pipelines/index.js";
import { type Unit, units } from "@ec2u/data-shared/units/index.js";
import type { Optional } from "@grafctory/core";
import { immutable } from "@grafctory/core/values";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { type Fragment, getLeadId, insertLead, lookupLead, removeLead } from "@kxta/sync/item.js";
import { getNotes } from "../../../../_/notes.js";
import { translateUnit } from "./index.js";


/**
 * The translation pipeline, stating the English name and description of the units no source names in English.
 */
export const TranslationPipeline: Pipeline = immutable({

	id: getPipelineId("units-translation"),

	label: "Units / EC2U / Translation",
	...await getNotes(import.meta.url),

	dataset: pipelines.id,

	targets: [units.id]

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Translates the name and description of a unit to English, where no source states them in English.
 *
 * Keeps one derived lead per unit, stating the local texts it translated beside their English translation and
 * flagged as generated, so that composition merges the translations at the level of their language tag. The lead is
 * redone only when the local texts it was translated from change, and deleted once there is nothing left to translate.
 * A translation that fails leaves the lead as it stands, to be tried again on a later build.
 *
 * @param unit The identifier of the unit
 * @param university The identifier of the university whose language the local texts are written in, if known
 * @param stated The unit as composed from its primary and secondary leads
 */
export async function translation(
	unit: Reference, university: Optional<Reference>, stated: Fragment<typeof Unit>
): Promise<void> {

	const entry = getLeadId(TranslationPipeline.id, unit);

	const locale = university === undefined ? undefined : getPartner(university).locale;

	const source = {
		name: locale === undefined || typeof stated.prefLabel !== "object" || stated.prefLabel.en !== undefined
			? undefined
			: stated.prefLabel[locale],
		description: locale === undefined || stated.definition === undefined || stated.definition.en !== undefined
			? undefined
			: stated.definition[locale]
	};

	const held = await lookupLead(entry);
	const kept: Optional<Fragment<typeof Unit>> = held === undefined ? undefined : JSON.parse(held.content); // ours

	if ( locale === undefined || source.name === undefined && source.description === undefined ) {

		if ( held !== undefined ) {

			await removeLead(entry);

			logger.info`withdrawn translation of <${unit}>`;

		}

	} else if (
		kept !== undefined
		&& (typeof kept.prefLabel === "object" ? kept.prefLabel[locale] : undefined) === source.name
		&& kept.definition?.[locale] === source.description
	) {

		logger.debug`kept translation of <${unit}>`;

	} else {

		const translated = await translateUnit(locale, source, TranslationPipeline.id);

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

			await insertLead(entry, {
				generated: true,
				resource: unit,
				scanner: TranslationPipeline.id,
				content: JSON.stringify(fragment)
			});

			logger.info`translated <${unit}>`;

		}

	}

}
