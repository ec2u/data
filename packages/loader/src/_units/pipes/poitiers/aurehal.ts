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
import { units } from "@ec2u/data-shared/units/index.js";
import { opt } from "@grafctory/core";
import { intersection, multiple, nonempty } from "@grafctory/core/arrays";
import { immutable } from "@grafctory/core/values";
import { delta, type Delta, retire, settle, type Tally } from "@grafctory/data-store";
import { fetch } from "@grafctory/data-url";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { flat, fork, map, mix, tee } from "@grafctory/flow/tasks";
import { json, link } from "@grafctory/mime-json";
import type { Reference } from "@grafctory/qest/state";
import { log } from "@grafctory/tape";
import { matches } from "@kxta/mime-json/index.js";
import { getNotes } from "../../../_/notes.js";
import { execute } from "../../../index.core.js";
import { type Fragment, getTakeId, listTakes, lookupTake, Take } from "../../_.js";
import { getRNSRCode } from "./rnsr.js";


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
 * The least share of the structures with a stated take that a scan must list before unlisted ones are retracted.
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
	await execute(AureHAL);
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
	readonly rnsr_s?: readonly string[]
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
 * Walks the tree of valid structures under Poitiers University level by level, down to the last one, and keeps one
 * take per structure, identified by its auréHal identifier, stating the national structure numbers auréHal records
 * for it as its identity. Names are stated in French and, where auréHal follows
 * them with a translation, in English; names and acronyms are cleared of the trailing brackets naming Poitiers or
 * repeating a unit code of the structure. The first unit code is stated as identifier and the structure type as its
 * French label, an unmapped type being logged and left out. Parent structures within the tree are named by the
 * identifiers of their own takes, to be resolved to units once takes are resolved. Takes are never preferred, as the
 * national register of research structures states the same units where both list them. A take auréHal no longer
 * lists is retracted, keeping its target, so composition removes its unit once no other take states anything about
 * it.
 *
 * Takes are committed one at a time, so a run cut short keeps those already committed and the next run carries on from
 * them; the pipeline itself, as its integration notes describe it, is stored again on every run. A tree that fails to
 * be retrieved or parsed fails the run before any take is written, a failing write costs its take alone, and a scan
 * listing fewer than half the structures with a stated take retracts none, logging a warning.
 *
 * @returns A promise resolving to a tally of the pipeline and of the takes recorded for the first time or again with
 * changed content, retracted as auréHal no longer lists their structure, or left as they were on a refused write
 *
 * @throws {@link !RangeError RangeError} If the store rejects a take as invalid
 */
export async function AureHAL(): Promise<Tally> {

	const recorded = new Date().toISOString();

	const structures = await gather();

	return pipe(
		(items(structures))
		(tee(
			insert(),
			remove()
		))
		(mix([delta(AureHALPipeline.id, Pipeline, AureHALPipeline)]))
		(settle())
	);


	async function gather(): Promise<readonly Structure[]> {

		const structures = await tree([Root], new Set([Root]));
		const scanned = structures.map(({ docid }) => docid);

		return structures.map(({ parentDocid_i = [], ...structure }) => ({
			...structure,
			parentDocid_i: intersection([parentDocid_i, scanned])
		}));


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
				fl: "docid,name_s,acronym_s,url_s,type_s,code_s,rnsr_s,parentDocid_i",
				sort: "docid asc",
				rows: String(Rows),
				start: String(start),
				wt: "json"
			})}`;
		}

	}

	function insert(): Task<Structure, Delta> {
		return fork(Concurrency, flat(map(async (structure: Structure): Promise<readonly Delta[]> => {

			const take = identify(structure);

			const stated = fragment(structure);
			const stored = await lookupTake(take);

			return stored !== undefined && matches(stated, opt(stored.fragment, JSON.parse)) ? [] : [delta(take, Take, {

				...stored,

				id: take,
				recorded,

				fragment: JSON.stringify(stated),
				identity: (structure.rnsr_s ?? []).map(getRNSRCode),

				source: AureHALPipeline.id

			})];

		})));


		function fragment({

			docid,

			name_s,
			acronym_s,

			url_s,
			type_s,

			code_s = [],
			parentDocid_i = []

		}: Structure): Fragment {

			const [local = name_s, english] = name_s.split(" = ");

			const parents = parentDocid_i.map(parent => getTakeId(AureHALPipeline.id, parent));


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

		function kind(type: string): Fragment["type"] {

			const label = Types[type];

			if ( label === undefined ) {

				logger.warning`unmapped structure type <${type}>`;

				return undefined;

			} else {

				return { [poitiers.locale]: label };

			}

		}

	}

	function remove(): Task<Structure, Delta> {
		return structures => pipe(
			(items(structures))
			(map(identify))
			(retire({ survival: Quorum, existing: pipe((items(listTakes(AureHALPipeline.id)))(flat())) }))
			(flat(map(async (take): Promise<readonly Delta[]> => opt(await lookupTake(take),
				({ fragment, identity, embedding, ...kept }) => [delta(take, Take, { ...kept, recorded })],
				[]
			))))
		);
	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

function identify(structure: Structure): Reference {
	return getTakeId(AureHALPipeline.id, structure.docid);
}
