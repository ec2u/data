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
import { type Unit, units } from "@ec2u/data-shared/units/index.js";
import { opt } from "@grafctory/core";
import { multiple, nonempty } from "@grafctory/core/arrays";
import { immutable } from "@grafctory/core/values";
import { createStore } from "@grafctory/data-store";
import { fetch } from "@grafctory/data-url";
import { type Feed, pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { each, toArray, toSet } from "@grafctory/flow/sinks";
import { chain, flat, fork, map, tee } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { json, link } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { matches } from "@kxta/mime-json/index.js";
import type { Fragment } from "@kxta/sync/item.js";
import { getNotes } from "../../../../_/notes.js";
import { execute } from "../../../../index.core.js";
import { insertClaim, listClaims, lookupClaim, removeClaim } from "../../_item.core.js";
import { getItemClaimId } from "../../_item.js";


/**
 * The auréHal pipeline, stating the research structures of Poitiers University.
 */
export const AureHALPipeline: Pipeline = immutable({

	id: getPipelineId("units-poitiers-aurehal"),

	...await getNotes(import.meta.url),

	dataset: pipelines.id,
	university: poitiers.id,

	targets: [units.id]

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const DataURL = "https://api.archives-ouvertes.fr/ref/structure/";
const PageURL = "https://aurehal.archives-ouvertes.fr/structure/read/id/";

/**
 * The auréHal identifier of Poitiers University, the root of the scanned tree.
 */
const Root = "54493";

/**
 * The structures drawn per request; a shorter page ends a level.
 */
const Rows = 100;

/**
 * The least share of the structures with a claim that a scan must list before unlisted ones lose their claims.
 */
const Quorum = 0.5;

/**
 * The most structures stated at the same time, bounding the store lookups in flight.
 */
const Concurrency = 8;

/**
 * The French labels of the structure types, keyed by the type as auréHal codes it.
 */
const Types: Readonly<Record<string, string>> = immutable({
	laboratory: "Laboratoire",
	regrouplaboratory: "Regroupement de laboratoires",
	researchteam: "Équipe de recherche",
	department: "Département"
});

const Prefix = /^Université de Poitiers\s+–\s+/u;
const Bracket = /\s*\[([^[\]]*)\]$/u;
const Poitiers = /^(?:Université de |University of )?Poitiers$/iu;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const logger = log(import.meta.url);


if ( import.meta.main ) {
	await execute(() => pipe(
		(items(AureHAL()))
		(each(logger.info))
	));
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A research structure as the auréHal structure API describes it.
 *
 * Its identifier and name are always stated; its other facts may be missing.
 */
type Structure = {

	readonly docid: string

	readonly name_s: string
	readonly acronym_s?: string

	readonly url_s?: string
	readonly type_s?: string

	readonly code_s?: readonly string[]
	readonly parentDocid_i?: readonly string[]

}

/**
 * A page of structures as the auréHal structure API answers a query.
 */
type Answer = {

	readonly response: {
		readonly docs: readonly Structure[]
	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates the discovery pipeline for auréHal, the directory of research structures of the French open archive HAL.
 *
 * Stores the pipeline description as the code states it, then walks the tree of valid structures under Poitiers
 * University level by level, down to the last one, and keeps one claim per structure, identified by its auréHal
 * identifier. Names are stated in French and, where auréHal follows them with a translation, in English; names and
 * acronyms are cleared of the trailing brackets naming Poitiers or repeating a unit code of the structure. The first
 * unit code is stated as identifier and the structure type as its French label, an unmapped type being logged and
 * left out. Parent structures within the tree are named by the identifiers of their own claims, to be resolved once
 * claims are grouped into items. Claims are never preferred, as the national register of research structures states
 * the same units where both list them. A page that fails to be retrieved or parsed fails the run, changing no claim
 * at all.
 *
 * @returns A feed of the identifiers of the claims stated for the first time, stated again with changed content, or
 * withdrawn as auréHal no longer lists their structure
 */
export function AureHAL(): Feed<Reference> {

	return pipe(
		(items(metadata().then(() => tree([Root], new Set([Root])))))
		(flat(map((structures: readonly Structure[]) => pipe(
			(items(structures))
			(tee(
				insert(new Set(structures.map(({ docid }) => docid))),
				remove()
			))
		))))
	);


	async function metadata(): Promise<void> {
		await service(createStore).insert({ entry: AureHALPipeline.id, shape: Pipeline, state: AureHALPipeline });
	}

	function insert(scanned: ReadonlySet<string>): Task<Structure, Reference> {
		return fork(Concurrency, flat(map(async (structure: Structure): Promise<readonly Reference[]> => {

			const claim = getClaimId(structure.docid);

			const stated = fragment(structure, scanned);
			const stored = await lookupClaim(claim);

			if ( matches(stated, opt(stored?.fragment, JSON.parse)) ) {

				return [];

			} else {

				await insertClaim(claim, {
					preferred: false,
					fragment: JSON.stringify(stated),
					source: AureHALPipeline.id,
					target: units.id
				});

				return [claim];

			}

		})));
	}

	function remove(): Task<Structure, Reference> {
		return chain(async (structures: Feed<Structure>): Promise<readonly Reference[]> => {

			const listed = await pipe(
				(items(structures))
				(map(({ docid }) => getClaimId(docid)))
				(toSet())
			);

			const claims = await listClaims(AureHALPipeline.id);

			if ( listed.size < claims.length*Quorum ) {

				logger.warning`refused withdrawal with <${listed.size}> listed structures for <${claims.length}> claims`;

				return [];

			} else {

				const unlisted = claims.filter(claim => !listed.has(claim));

				await Promise.all(unlisted.map(async claim => {

					await removeClaim(claim);

					logger.info`withdrawn <${claim}>`;

				}));

				return unlisted;

			}

		});
	}


	async function tree(parents: readonly string[], known: ReadonlySet<string>): Promise<readonly Structure[]> {

		if ( parents.length === 0 ) {

			return [];

		} else {

			const children = (await level(parents, 0)).filter(({ docid }) => !known.has(docid));
			const docids = children.map(({ docid }) => docid);

			return [...children, ...await tree(docids, new Set([...known, ...docids]))];

		}

	}

	async function level(parents: readonly string[], start: number): Promise<readonly Structure[]> {

		const structures = await pipe(
			(items(query(parents, start)))
			(fetch())
			(json<Answer>())
			(flat(map(({ response }: Answer) => response.docs)))
			(toArray())
		);

		return structures.length < Rows
			? structures
			: [...structures, ...await level(parents, start+Rows)];

	}

	function query(parents: readonly string[], start: number): string {
		return `${DataURL}?${new URLSearchParams({
			q: `parentDocid_i:(${parents.join(" OR ")})`,
			fq: "valid_s:VALID",
			fl: "docid,name_s,acronym_s,url_s,type_s,code_s,parentDocid_i",
			sort: "docid asc",
			rows: String(Rows),
			start: String(start),
			wt: "json"
		})}`;
	}


	function fragment({

		docid,

		name_s,
		acronym_s,

		url_s,
		type_s,

		code_s = [],
		parentDocid_i = []

	}: Structure, scanned: ReadonlySet<string>): Fragment<typeof Unit> {

		const [local = name_s, english] = name_s.split(" = ");

		const parents = parentDocid_i.filter(parent => scanned.has(parent)).map(getClaimId);


		return immutable({

			identifier: code_s[0]?.trim(),
			isDefinedBy: link(`${PageURL}${docid}`, "browsable"),

			prefLabel: {
				[poitiers.locale]: clean(local, code_s),
				...opt(english, label => ({ en: clean(label, code_s) }))
			},

			altLabel: opt(acronym_s, acronym => clean(acronym, code_s)),

			homepage: multiple(opt(url_s, url => link(url, "browsable"))),

			type: opt(type_s, kind),

			unitOf: parents.length === 0 ? undefined : nonempty(parents)

		});

	}

	function clean(label: string, codes: readonly string[]): string {

		const stripped = label.trim().replace(Prefix, "");
		const bracket = stripped.match(Bracket);

		return bracket !== null && redundant(bracket[1] ?? "", codes)
			? clean(stripped.slice(0, bracket.index), codes)
			: stripped;

	}

	function redundant(bracket: string, codes: readonly string[]): boolean {

		const compacted = new Set(codes.map(compact));

		return Poitiers.test(bracket.trim()) || bracket.split(",").every(code => compacted.has(compact(code)));

	}

	function compact(code: string): string {
		return code.replace(/\s+/gu, "").toUpperCase();
	}

	function kind(type: string): Fragment<typeof Unit>["type"] {

		const label = Types[type];

		if ( label === undefined ) {

			logger.warning`unmapped structure type <${type}>`;

			return undefined;

		} else {

			return { [poitiers.locale]: label };

		}

	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

function getClaimId(docid: string): Reference {
	return getItemClaimId(AureHALPipeline.id, docid);
}
