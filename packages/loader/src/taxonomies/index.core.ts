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

import { taxonomies, Taxonomies, Taxonomy } from "@ec2u/data-shared/taxonomies/index.js";
import { memo } from "@grafctory/core";
import { by } from "@grafctory/core/order";
import type { Markdown, Text } from "@grafctory/core/strings";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { cosine, decompress, type Distance, type Vector } from "@grafctory/llms/vectors";
import { createGoogleAI, embedding } from "@grafctory/llms-google";
import { validate } from "@grafctory/mime-jsonld";
import { delta, lookup, settle } from "@grafctory/data-store";
import type { Reference } from "@grafctory/qest/state";
import { log, report, time } from "@grafctory/tape";
import { execute } from "../index.core.js";


const logger = log(import.meta.url);

const vocabularies = memo(async (id: Reference) => {

	const [vocabulary] = await pipe(
		(lookup({

			entry: id,
			shape: Taxonomy,

			model: {

				label: {},

				resources: {
					id: {},
					prefLabel: { en: {} },
					altLabel: { en: {} },
					definition: { en: {} },
					broader: {},
					narrower: {},
					related: {},
					embedding: {}
				}

			}

		}))
		(toArray())
	);

	if ( vocabulary === undefined ) {
		throw new RangeError(`unknown taxonomy <${id}>`);
	}

	const { label, resources: stored = [] } = vocabulary;

	// linked concepts are named alongside their labels, so that a consumer weighs a concept against the neighbourhood
	// it stands in, without having to look up any of the concepts it is linked to one by one

	const labels = new Map(stored.map(({ id, prefLabel }) => [id, prefLabel.en]));

	return {

		label,

		concepts: stored.map(({
			prefLabel, altLabel, definition, broader, narrower, related, embedding, ...concept
		}) => ({

			...concept,

			// concepts are weighed in English, the pivot language every item is translated into for classification

			prefLabel: prefLabel.en,

			// a property the concept states nothing for is left out of the model, rather than stated as an empty array

			altLabel: altLabel?.en ?? [],
			definition: definition?.en,

			broader: refs(broader),
			narrower: refs(narrower),
			related: refs(related),

			embedding: decompress(embedding)

		}))

	};


	function refs(ids: undefined | readonly Reference[]): readonly TopicReference[] {
		return (ids ?? []).map(id => ({ id, prefLabel: labels.get(id) }));
	}

});


if ( import.meta.main ) {
	await execute(Metadata);
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type ConceptMatch = ConceptEntry & {

	readonly distance: Distance

}

export type ConceptEntry = {

	readonly id: Reference

	readonly prefLabel: Text
	readonly altLabel: readonly Text[]
	readonly definition?: Markdown

	readonly broader: readonly TopicReference[]
	readonly narrower: readonly TopicReference[]
	readonly related: readonly TopicReference[]

}

export type TopicReference = {

	readonly id: Reference
	readonly prefLabel?: Text

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export async function Metadata() {

	return pipe(
		(items([taxonomies]))
		(validate(Taxonomies))
		(map(catalogue => delta(taxonomies.id, Taxonomies, catalogue)))
		(settle({ atomic: true }))
	);

}


export async function getConceptEmbedding(text: Text): Promise<Vector> {

	const ai = service(createGoogleAI);

	if ( text.trim() === "" ) {
		throw new RangeError("expected non-blank text");
	}

	return time(embed, (vector, elapsed) => logger.info
		`embedded <${report(text.length)}> chars as <${report(vector.length)}> components in <${report(elapsed)}> ms`
	);

	async function embed() {
		return embedding(await ai.models.embedContent({

			model: "gemini-embedding-2",
			contents: text,

			config: {
				taskType: "CLASSIFICATION",
				outputDimensionality: 768
			}

		}));
	}

}


/**
 * Retrieves the label of a vocabulary.
 *
 * A vocabulary rooted at a taxonomy is labelled as the taxonomy; one rooted at a concept is labelled with the taxonomy
 * followed by the concept, so that a generation reads which part of the taxonomy it is offered.
 *
 * @param root The identifier of the taxonomy or concept the vocabulary is rooted at
 *
 * @returns A promise resolving to the English label of the vocabulary rooted at `root`
 *
 * @throws {@link !RangeError RangeError} If `root` names neither a taxonomy nor one of its concepts
 */
export async function getVocabularyLabel(root: Reference): Promise<Text> {

	const taxonomy = getTaxonomyId(root);
	const { label, concepts } = await vocabularies(taxonomy);

	const concept = concepts.find(({ id }) => id === root);

	if ( root === taxonomy ) {

		return label;

	} else if ( concept !== undefined ) {

		return `${label} › ${concept.prefLabel}`;

	} else {

		throw new RangeError(`unknown concept <${root}>`);

	}

}

/**
 * Retrieves the concepts of a vocabulary closest in meaning to a query.
 *
 * @param root The identifier of the taxonomy or concept the vocabulary is rooted at
 * @param query The text to match concepts against
 *
 * @returns A promise resolving to the concepts in the vocabulary rooted at `root`, closest to `query` first
 *
 * @throws {@link !RangeError RangeError} If `root` belongs to no known taxonomy
 */
export async function getConceptMatches(root: Reference, query: Text): Promise<readonly ConceptMatch[]> {

	const [vector, { concepts }] = await Promise.all([

		getConceptEmbedding(query),
		vocabularies(getTaxonomyId(root))

	]);

	return concepts

		.filter(({ id }) => isInBranch(root, id))

		.map(({ embedding, ...concept }) => ({

			...concept,

			distance: cosine(vector, embedding)

		}))

		.sort(by(({ distance }) => distance));

}

/**
 * Retrieves the concepts a browse of a vocabulary returns, as defined by {@link isBrowsed}.
 *
 * @param root The identifier of the taxonomy or concept the vocabulary is rooted at
 * @param selection The identifiers of the concepts to retrieve; empty or `undefined` for the top of the vocabulary
 *
 * @returns A promise resolving to the concepts browsed in the vocabulary rooted at `root`, sorted by identifier
 *
 * @throws {@link !RangeError RangeError} If `root` belongs to no known taxonomy
 */
export async function getConceptEntries(
	root: Reference,
	selection?: readonly Reference[]
): Promise<readonly ConceptEntry[]> {

	const { concepts } = await vocabularies(getTaxonomyId(root));

	return concepts

		.filter(concept => isBrowsed(concept, root, selection))

		.sort(by(({ id }) => id))

		.map(({ embedding, ...record }) => record);

}


/**
 * Identifies the taxonomy a vocabulary belongs to.
 *
 * Taxonomy identifiers stand one path segment under the taxonomy catalogue, and concept identifiers extend the one of
 * their taxonomy by further path segments, so the taxonomy is read off the identifier without consulting the store.
 *
 * @param root The identifier of a taxonomy or concept
 *
 * @returns The identifier of `root` if it names a taxonomy; the identifier of its taxonomy if it names a concept
 *
 * @throws {@link !RangeError RangeError} If `root` doesn't stand under the taxonomy catalogue
 */
export function getTaxonomyId(root: Reference): Reference {

	const name = root.startsWith(taxonomies.id) ? root.slice(taxonomies.id.length).split("/")[0] ?? "" : "";

	if ( name === "" ) {
		throw new RangeError(`expected taxonomy or concept identifier <${root}>`);
	}

	return `${taxonomies.id}${name}`;

}

/**
 * Checks whether a concept stands in a vocabulary.
 *
 * Concept identifiers are slash-separated paths along the hierarchy of their taxonomy, so a vocabulary holds its root
 * and every concept whose identifier extends it by further path segments: every concept of the taxonomy for a
 * vocabulary rooted at a taxonomy, and the branch under it for a vocabulary rooted at a concept.
 *
 * @param root The identifier of the taxonomy or concept the vocabulary is rooted at
 * @param id The identifier of the concept to check
 *
 * @returns `true` if `id` is `root` or stands under it; `false` otherwise
 */
export function isInBranch(root: Reference, id: Reference): boolean {
	return id === root || id.startsWith(`${root}/`);
}

/**
 * Checks whether a concept is among those a browse returns.
 *
 * With no concept named, a browse returns the concepts standing at the top of the vocabulary: the top concepts of a
 * taxonomy, or those standing directly under the concept a vocabulary is rooted at; with concepts named, it returns
 * those of them that stand in the vocabulary, leaving out any named concept from elsewhere.
 *
 * @param concept The concept to check
 * @param root The identifier of the taxonomy or concept the vocabulary is rooted at
 * @param selection The identifiers of the concepts named; empty or `undefined` for the top of the vocabulary
 *
 * @returns `true` if `concept` is returned by the browse; `false` otherwise
 */
export function isBrowsed(
	concept: Pick<ConceptEntry, "id" | "broader">,
	root: Reference,
	selection?: readonly Reference[]
): boolean {

	const { id, broader } = concept;

	if ( selection !== undefined && selection.length > 0 ) {

		return selection.includes(id) && isInBranch(root, id);

	} else if ( root === getTaxonomyId(root) ) {

		return broader.length === 0;

	} else {

		return broader.some(parent => parent.id === root);

	}

}
