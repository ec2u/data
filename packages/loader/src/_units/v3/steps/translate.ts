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

/**
 * Translation of the units no source names or describes in English.
 *
 * The translation pipeline keeps one take per unit, already resolved to it and flagged as generated, stating the local
 * name and description it translated beside their English translation, so that composition merges the translations at
 * the level of their language tag. A take is translated again only once the local texts it was translated from change,
 * and deleted once a source states the unit in English or states nothing left to translate.
 *
 * Translations are admitted through the day's extraction allowance of the university. A translation that fails leaves
 * the take as it stands, to be tried again on a later run.
 *
 * @module
 */

import { getPartner } from "@ec2u/data-shared";
import { getPipelineId, Pipeline, pipelines } from "@ec2u/data-shared/pipelines/index.js";
import { units } from "@ec2u/data-shared/units/index.js";
import { schema } from "@grafctory/blue";
import { optional, resource } from "@grafctory/blue/resource";
import { string, text } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { isObject, isString, opt, type Optional } from "@grafctory/core";
import type { Tag } from "@grafctory/core/language";
import { markdown, tidy } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import { createStore } from "@grafctory/data-store";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { getResource } from "@grafctory/gear/space";
import { CompletionError, createGoogleAI, json, ThinkingLevel } from "@grafctory/llms-google";
import { budget, type Limits } from "@grafctory/llms/usage";
import { digest } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";
import { log, report } from "@grafctory/tape";
import { getNotes } from "../../../_/notes.js";
import { allowance } from "../../../_/sync/allowance.js";
import { getTakeId, insertTake, Take } from "../_.js";
import { type Basis, group, lookupSources, lookupTakes, merge, parse } from "./_.js";


/**
 * The translation pipeline, stating the English name and description of the units no source names in English.
 */
export const TranslationPipeline: Pipeline = immutable({
	id: getPipelineId("units-translation"),
	dataset: pipelines.id,
	targets: [units.id],
	...await getNotes(import.meta.url)
});


const Budget: Limits = {
	reserve: 1024, // the frame of the answer alone, as the lowest thinking level leaves no reasoning to cover
	density: 3/4, // output tokens a character of source text runs to, as a translation restates what it is given
	ceiling: 32768 // the longest description a unit page states, which no translation of it may be cut short of
};

const Seeds = [0, 1, 2]; // the stable one first, then the resampling a truncated answer is asked for again under


const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The English name and description of a unit.
 */
type Translation = State<typeof Translation>

function Translation() {
	return resource({

		name: "Translated Unit",
		description: "English translation of the name and description of a unit."

	}, {

		name: optional(text, {
			name: "English Name",
			description: "Name of the unit translated to English, stated only where a source name was given."
		}),

		description: optional(string, {
			name: "English Description",
			description: "Description of the unit translated to English, stated only where one was given."
		})

	});
}

/**
 * The local texts of a unit no source states in English, either possibly missing.
 */
type Texts = Readonly<{

	name?: string
	description?: string

}>

/**
 * A unit with the local texts its sources state and the translation take kept for it, if any.
 */
type Plan = Readonly<{

	unit: Reference
	texts: Texts
	kept: Optional<Basis>

}>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Translates to English the names and descriptions of the units of a university its sources state in no English.
 *
 * @param university The identifier of the university whose units are translated
 *
 * @returns A promise settling once every take due is translated, withdrawn or left for a later run
 *
 * @throws {@link !RangeError RangeError} Once the takes admitted are stated, if the allowance of the day left any out
 */
export async function translate(university: Reference): Promise<void> {

	const { locale } = getPartner(university);

	const sources = await lookupSources(university);
	const takes = await lookupTakes([...sources, TranslationPipeline.id]);

	const translations = new Map(takes.flatMap(take => take.source === TranslationPipeline.id ? [[take.target, take]] : []));

	const plans = [...group(takes.filter(({ source }) => source !== TranslationPipeline.id))]
		.map(([unit, backing]): Plan => ({
			unit,
			texts: local(merge(backing).fragment, locale),
			kept: translations.get(unit)
		}));

	const withdrawn = plans.filter(({ texts, kept }) => kept !== undefined && isEmpty(texts));
	const due = plans.filter(({ texts, kept }) => !isEmpty(texts) && !matches(kept, texts, locale));

	await Promise.all(withdrawn.map(({ unit }) => withdraw(unit)));

	const quota = allowance({
		source: `${TranslationPipeline.id}?university=${university}`,
		stored: plans.filter(({ kept }) => kept !== undefined).length
	});

	const translated = await pipe(
		(items(due))
		(quota.admit(({ unit, texts, kept }) => ({
			entry: unit,
			...opt(kept, ({ fragment }) => ({ stored: digest(local(parse(fragment), locale)) })),
			current: digest(texts)
		})))
		(map(plan => state(plan, locale)))
		(toArray())
	);

	logger.info`translated <${translated.filter(Boolean).length}> of <${due.length}> units due, withdrawn <${
		withdrawn.length}> translations`;

	quota.close();

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Translates the local texts of a unit and states them in its translation take.
 *
 * @returns A promise resolving to `true` if the take was stated; `false` if the translation failed
 */
async function state({ unit, texts }: Plan, locale: Tag): Promise<boolean> {

	const translated = await translateTexts(locale, texts, TranslationPipeline.id);

	if ( translated === undefined ) {

		return false;

	} else {

		const prefLabel = opt(texts.name, name => opt(translated.name, en => ({ [locale]: name, en })));
		const definition = opt(texts.description, description => opt(translated.description, en => ({ [locale]: description, en })));

		await insertTake(getTakeId(TranslationPipeline.id, unit), {
			source: TranslationPipeline.id,
			target: unit,
			generated: true,
			fragment: JSON.stringify({ prefLabel, definition })
		});

		logger.info`translated <${unit}>`;

		return true;

	}

}

/**
 * Deletes the translation take of a unit whose sources leave nothing to translate.
 */
async function withdraw(unit: Reference): Promise<void> {

	await service(createStore).delete({ entry: getTakeId(TranslationPipeline.id, unit), shape: Take });

	logger.info`withdrawn translation of <${unit}>`;

}


//// Texts /////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Picks the local texts of a unit stated in no English.
 *
 * @returns The name and description stated in `locale`, each only where none is stated in English
 */
function local(fragment: Readonly<Record<string, unknown>>, locale: Tag): Texts {

	const name = untranslated(fragment.prefLabel);
	const description = untranslated(fragment.definition);

	return {
		...(name === undefined ? {} : { name }),
		...(description === undefined ? {} : { description })
	};


	function untranslated(value: unknown): Optional<string> {
		return isObject(value) && value.en === undefined && isString(value[locale]) ? value[locale] : undefined;
	}

}

/**
 * Checks whether a translation take was translated from the given local texts.
 */
function matches(kept: Optional<Basis>, texts: Texts, locale: Tag): boolean {
	return opt(kept, ({ fragment }) => {

		const stated = local(parse(fragment), locale);

		return stated.name === texts.name && stated.description === texts.description;

	}) ?? false;
}

function isEmpty({ name, description }: Texts): boolean {
	return name === undefined && description === undefined;
}


//// Model /////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Translates the name and description of a unit to English.
 *
 * @param locale The language the texts are written in
 * @param texts The name and description to translate, either possibly missing
 * @param label The label charging the cost of the model calls to the caller
 *
 * @returns A promise resolving to the English texts, each stated only where the source one was given, or to
 * `undefined` if the model fails to translate them, as logged
 */
async function translateTexts(locale: Tag, { name, description }: Texts, label: string): Promise<Optional<Translation>> {

	try {

		const translated = await request(Seeds);

		return { ...translated, name: translated.name && tidy(translated.name) || undefined };

	} catch ( error ) {

		logger.error`failed to translate <${name ?? description}>: ${report(error)}`;

		return undefined;

	}


	async function request([seed, ...rest]: readonly number[]): Promise<Translation> {

		const response = await service(createGoogleAI).models.generateContent({

			model: "gemini-3.8-flash",

			contents: markdown`
				- language: ${locale}
				- name: ${name ?? ""}
				- description: ${description ?? ""}
			`,

			config: {

				labels: { pipe: label },

				seed,
				temperature: 0,
				maxOutputTokens: budget(Budget, [name, description]),
				thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }, // the lowest the model accepts

				systemInstruction: await getResource(".sys.md", import.meta.url),

				responseMimeType: "application/json",
				responseJsonSchema: schema(Translation)

			}

		});

		// an answer cut short is asked for again under a fresh seed, as the fixed sampling would make a plain retry
		// repeat it and a weaker model would leave more out, not less

		try {

			return json<Translation>(response);

		} catch ( error ) {

			if ( error instanceof CompletionError && error.kind === "budget" && rest.length > 0 ) {

				return request(rest);

			} else {

				throw error;

			}

		}

	}

}
