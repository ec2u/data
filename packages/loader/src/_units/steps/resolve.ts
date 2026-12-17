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
 * Resolution of unit takes to their target units.
 *
 * Every take recorded by a pipeline starts with no target. Resolution settles the unit it is a partial view of: a unit
 * already targeted by other takes where the identity or the embedding of the take points to one, or where the model
 * judges it among the units its embedding falls near; a new unit otherwise, which later takes then resolve to.
 *
 * Takes are resolved one at a time, each committed on its own, so an interrupted run loses nothing: a new unit is named
 * after the take proposing it, and the next run resolves the takes still left without a target alike.
 *
 * @module
 */

import { pipelines, Pipelines } from "@ec2u/data-shared/pipelines/index.js";
import { units } from "@ec2u/data-shared/units/index.js";
import { schema } from "@grafctory/blue";
import { reference } from "@grafctory/blue/reference";
import { multiple, optional, resource } from "@grafctory/blue/resource";
import { iri } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { opt, type Optional } from "@grafctory/core";
import { intersects } from "@grafctory/core/arrays";
import { by, descending } from "@grafctory/core/order";
import { resolve as resolveIRI } from "@grafctory/core/resource";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import { getResource } from "@grafctory/gear/space";
import { createGoogleAI, json } from "@grafctory/llms-google";
import { cosine, decompress, type Distance, type Vector } from "@grafctory/llms/vectors";
import type { Reference } from "@grafctory/qest/state";
import { log, report } from "@grafctory/tape";
import { model } from "@kxta/blue/index.js";
import { Take } from "../_.js";
import { parse } from "./_.js";
import { keys, resemblance } from "./resemble.js";


/**
 * The greatest cosine distance at which a take resolves to the unit of a known take without judgement.
 */
const MatchThreshold: Distance = 0.1; // !!! tune on the Poitiers takes

/**
 * The greatest cosine distance at which the unit of a known take is still judged as a candidate.
 */
const CandidateThreshold: Distance = 0.3; // !!! tune on the Poitiers takes

/**
 * The least resemblance at which a take with no embedding resolves to the unit of a known take without judgement.
 */
const ResemblanceThreshold = 0.85;

/**
 * The least resemblance at which the unit of a known take is still judged as a candidate for a take with no embedding.
 */
const ResemblanceCandidate = 0.4;

/**
 * The most candidate units judgement chooses among.
 */
const ShortlistSize = 5;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A resolved take, reduced to the facts later takes are matched against.
 */
type Known = Readonly<{

	id: Reference
	target: Reference
	fragment: Optional<string>
	identity: readonly string[]
	embedding: Optional<Vector>

}>

/**
 * A known unit, with its distance from a take in the semantic space.
 */
type Match = readonly [target: Reference, distance: Distance]

/**
 * A known unit, with how closely its takes resemble a take.
 */
type Resemblance = readonly [target: Reference, score: number]

/**
 * A take paired with the unit it resolves to.
 */
type Assignment = readonly [take: Take, target: Reference]

/**
 * The progress of a resolution run: the takes resolved so far and the takes later ones are matched against.
 */
type Progress = Readonly<{

	assignments: readonly Assignment[]
	index: readonly Known[]

}>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

function Verdict() {
	return resource({

		name: "Unit Verdict",
		description: "The candidate unit a take is a view of, if any"

	}, {

		unit: optional(iri, {
			name: "Unit",
			description: `
				The identifier of the candidate unit the take is a view of, copied exactly from the candidates;
				absent where it is a view of none of them.
			`
		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Resolves every take still without a target to its target unit.
 *
 * Takes are resolved in the order they were recorded, so a take proposing a new unit gathers the takes recorded
 * after it in the same run.
 *
 * @returns A promise resolving to the identifiers of the units that gained takes, new units included
 */
export async function resolve(): Promise<readonly Reference[]> {

	const takes = await lookupTakes();

	const pending = takes
		.filter(({ target }) => target === undefined)
		.sort(by(({ recorded }) => recorded));

	const index = takes.flatMap(({ target, ...take }) => target === undefined ? [] : [known(take, target)]);

	const { assignments } = await pending.reduce(async (progress: Promise<Progress>, take): Promise<Progress> => {

		const { assignments, index } = await progress;
		const target = await settle(take, index);

		return {
			assignments: [...assignments, [take, target]],
			index: [...index, known(take, target)]
		};

	}, Promise.resolve<Progress>({ assignments: [], index }));

	await Promise.all(assignments.map(([{ id }, target]) => service(createStore).mutate({
		entry: id,
		shape: Take,
		state: { target }
	})));

	return [...new Set(assignments.map(([, target]) => target))];

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Picks the unit a take is a view of, naming a new one where no known take points to any.
 *
 * Shared identifiers prevail over embeddings, as they name a unit beyond doubt; a unit close enough in the semantic
 * space prevails over judgement, which only settles the near misses. A take stating no embedding is matched on how
 * closely it resembles known takes instead, and judged among the units resembling it most.
 */
async function settle(take: Take, index: readonly Known[]): Promise<Reference> {

	const ranking = rank(take, index);
	const resembling = resemble(take, index);

	const shortlist: readonly (readonly [Reference, number])[] = take.embedding === undefined
		? resembling.filter(([, score]) => score >= ResemblanceCandidate)
		: ranking.filter(([, distance]) => distance <= CandidateThreshold);

	return identify(take, index)
		?? approximate(take, ranking)
		?? recognise(take, resembling)
		?? await judge(take, index, shortlist.slice(0, ShortlistSize))
		?? name(take);

}

/**
 * Matches a take on the normalised identifiers it shares with a known take.
 */
function identify(take: Take, index: readonly Known[]): Optional<Reference> {

	const target = index.find(({ identity }) => intersects([identity, take.identity ?? []]))?.target;

	if ( target !== undefined ) {
		logger.info`identified <${target}> for <${take.id}>`;
	}

	return target;

}

/**
 * Matches a take on the known unit closest to it in the semantic space, if close enough.
 */
function approximate(take: Take, ranking: readonly Match[]): Optional<Reference> {

	const [target, distance] = ranking.find(([, distance]) => distance <= MatchThreshold) ?? [];

	if ( target !== undefined ) {
		logger.info`approximated <${target}> for <${take.id}> at <${distance?.toFixed(3)}>`;
	}

	return target;

}

/**
 * Matches a take stating no embedding on the known unit resembling it most, if close enough.
 */
function recognise(take: Take, resembling: readonly Resemblance[]): Optional<Reference> {

	const [target, score] = take.embedding === undefined
		? resembling.find(([, score]) => score >= ResemblanceThreshold) ?? []
		: [];

	if ( target !== undefined ) {
		logger.info`recognised <${target}> for <${take.id}> at <${score?.toFixed(2)}>`;
	}

	return target;

}

/**
 * Asks the model which of the candidate units a take is a view of, if any.
 *
 * A unit the model names outside the shortlist, or a call that fails, matches nothing.
 *
 * @param shortlist The candidate units, each with the distance or resemblance it was shortlisted at
 */
async function judge(
	take: Take,
	index: readonly Known[],
	shortlist: readonly (readonly [Reference, number])[]
): Promise<Optional<Reference>> {

	if ( shortlist.length === 0 ) {

		return undefined;

	} else {

		const unit = await ask(take, index, shortlist);
		const target = shortlist.some(([target]) => target === unit) ? unit : undefined;

		logger.info`judged <${target ?? "none"}> for <${take.id}> among [${
			shortlist.map(([target, measure]) => `${target} ${measure.toFixed(3)}`).join(", ")}]`;

		return target;

	}

}

/**
 * Names a new unit after the take proposing it, so a rerun of an interrupted resolution names it alike.
 */
function name(take: Take): Reference {

	const target = resolveIRI(units.id, take.id.replace(/^urn:uuid:/, ""));

	logger.info`named <${target}> for <${take.id}>`;

	return target;

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

function known({ id, fragment, identity, embedding }: Omit<Take, "target">, target: Reference): Known {
	return {
		id,
		target,
		fragment,
		identity: identity ?? [],
		embedding: opt(embedding, decompress)
	};
}

/**
 * Ranks the known units by their distance from a take in the semantic space, closest first.
 *
 * A unit stands at the distance of the closest of its takes.
 */
function rank(take: Take, index: readonly Known[]): readonly Match[] {

	// !!! rank on the store (grafctory/qest#40)

	const embedding = opt(take.embedding, decompress);

	const matches = embedding === undefined ? [] : index
		.flatMap(({ target, embedding: other }): readonly Match[] =>
			other === undefined ? [] : [[target, cosine(embedding, other)]]
		)
		.sort(by(([, distance]) => distance, descending));

	return [...new Map(matches)] // later entries prevail, keeping the closest take of each unit
		.sort(by(([, distance]) => distance));

}

/**
 * Ranks the known units by how closely their takes resemble a take, most resembling first.
 *
 * A unit stands at the resemblance of the most resembling of its takes.
 */
function resemble(take: Take, index: readonly Known[]): readonly Resemblance[] {

	const targets = new Map(index.map(({ id, target }) => [id, target]));
	const resolve = (id: Reference) => targets.get(id);

	const stated = keys(parse(take.fragment), resolve);

	const matches = index
		.flatMap(({ target, fragment }): readonly Resemblance[] => fragment === undefined ? [] : [
			[target, resemblance(stated, keys(parse(fragment), resolve))]
		])
		.sort(by(([, score]) => score));

	return [...new Map(matches)] // later entries prevail, keeping the most resembling take of each unit
		.sort(by(([, score]) => score, descending));

}

async function ask(
	take: Take,
	index: readonly Known[],
	shortlist: readonly (readonly [Reference, number])[]
): Promise<Optional<Reference>> {
	try {

		const response = await service(createGoogleAI).models.generateContent({

			model: "gemini-3.8-flash",

			contents: JSON.stringify({
				take: opt(take.fragment, parse),
				candidates: shortlist.map(([unit]) => ({
					unit,
					takes: index.flatMap(({ target, fragment }) => target === unit && fragment !== undefined
						? [parse(fragment)]
						: []
					)
				}))
			}),

			config: {

				labels: { pipe: "units-resolve" },

				seed: 0,
				temperature: 0,
				maxOutputTokens: 8192,

				systemInstruction: await getResource(".sys.md", import.meta.url),

				responseMimeType: "application/json",
				responseJsonSchema: schema(Verdict)

			}

		});

		return json<State<typeof Verdict>>(response).unit;

	} catch ( error ) {

		logger.error`failed to judge <${take.id}> among <${shortlist.length}> candidates: ${report(error)}`;

		return undefined;

	}
}

async function lookupTakes(): Promise<readonly Take[]> {

	const sources = await lookupPipelines();

	return sources.length === 0 ? [] : opt(await service(createStore).lookup({
		virtual: true,
		entry: `urn:uuid:${crypto.randomUUID()}`,
		shape: resource({ takes: multiple(reference(Take)) }),
		model: { takes: { ...model(Take), "?source": sources } } // !!! DSL
	}), ({ takes = [] }) => takes, []);

}

async function lookupPipelines(): Promise<readonly Reference[]> {

	return opt(await service(createStore).lookup({
		entry: pipelines.id,
		shape: Pipelines,
		model: { resources: { id: {}, "?targets": [units.id] } } // !!! DSL
	}), ({ resources = [] }) => resources.map(({ id }) => id), []);

}
