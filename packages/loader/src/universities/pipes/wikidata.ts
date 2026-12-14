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

import { LabelLength, Place } from "@ec2u/data-shared";
import { universities, University } from "@ec2u/data-shared/universities/index.js";
import { WGSPoint } from "@kxta/open/geo.js";
import { Wikidata as WikidataVocabulary } from "@kxta/open/wikidata.js";
import { opt, type Optional } from "@grafctory/core";
import { clip, fill, tidy } from "@grafctory/core/strings";
import { pipe, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { distinct, flat, map, tee, trim } from "@grafctory/flow/tasks";
import { getResource } from "@grafctory/gear/space";
import { createFetch } from "@grafctory/http";
import { headers } from "@grafctory/http/headers";
import { validate } from "@grafctory/mime-jsonld";
import { select } from "@grafctory/data-sparql";
import { delta, type Delta, settle } from "@grafctory/data-store";
import { lexical } from "@grafctory/trio";
import { type SPARQL, type Tuple, variable } from "@grafctory/wire-sparql";
import { createHTTPRepository } from "@grafctory/wire-sparql-http";
import { reference } from "@grafctory/wire-sparql/builder";
import { execute } from "../../index.core.js";
import seeds from "../index.json" with { type: "json" };


const wikidata = createHTTPRepository({
	query: WikidataVocabulary.Endpoint,
	fetch: createFetch(headers({ "User-Agent": "EC2U Knowledge Hub (https://data.ec2u.eu/)" })) // required by Wikidata
});


if ( import.meta.main ) {
	await execute(Wikidata);
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export async function Wikidata() {

	const harvested = new Date().toISOString();

	return pipe(
		(items(getResource(".ql", import.meta.url)))
		(bind())
		(select(wikidata))
		(tee(
			partners(harvested),
			places()
		))
		(settle({ atomic: true }))
	);


	function bind(): Task<SPARQL> {
		return map(query => fill(query, {

			universities: Object.entries(seeds)
				.flatMap(([id, { seeAlso }]) => seeAlso.map(entity => `(${reference(id)} ${reference(entity)})`))
				.join("\n")

		}));
	}

	function partners(harvested: string): Task<Tuple, Delta> {
		return tuples => pipe(
			(items(tuples))
			(map(function (tuple: Tuple): unknown {

				const id = lexical(tuple[variable("id")]);
				const seed = seeds[id as keyof typeof seeds]; // ;(ids are bound from the seed keys)

				return {

					label: seed.prefLabel,

					dataset: universities.id,

					inception: year(tuple),
					students: number(tuple),

					...point(tuple, "coordinates"),

					city: value(tuple, "city"),
					country: value(tuple, "country"),

					...seed,

					// the seed English name stays authoritative, alongside the names Wikidata states in local languages

					prefLabel: { ...names(tuple, "university"), en: seed.prefLabel },

					id

				};

			}))
			(validate(University))
			(map(university =>
				delta(university.id, University, { ...university, harvested })
			))
		);
	}

	function places(): Task<Tuple, Delta> {
		return tuples => pipe(
			(items(tuples))
			(trim(flat(map(tuple => [
				place(tuple, "city"),
				place(tuple, "country")
			]))))
			(distinct(place => place.id))
			(validate(Place))
			(map(place =>
				delta(place.id, Place, place)
			))
		);
	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

function year(tuple: Tuple): Optional<string> {
	return value(tuple, "inception")?.slice(0, 4);
}

function number(tuple: Tuple): Optional<number> {
	return opt(value(tuple, "students"), Number);
}

function place(tuple: Tuple, name: string): Optional<Partial<Place>> {
	return opt(value(tuple, name), id => ({
		id,
		label: names(tuple, name),
		...point(tuple, `${name}Coordinates`)
	}));
}

// names come back as tab-separated `tag=name` entries in every language of the alliance, and are narrowed to English
// and the official languages of the country the university stands in

function names(tuple: Tuple, name: string): Optional<{ readonly [tag: string]: string }> {

	const languages = ["en", ...(value(tuple, "languages")?.split(" ") ?? [])];

	const entries = (value(tuple, `${name}Names`)?.split("\t") ?? [])
		.map((entry): [string, string] => [
			entry.slice(0, entry.indexOf("=")),
			clip(tidy(entry.slice(entry.indexOf("=")+1)), LabelLength)
		])
		.filter(([tag]) => languages.includes(tag));

	return entries.length === 0 ? undefined : Object.fromEntries(entries);

}

function point(tuple: Tuple, variable: string): Optional<WGSPoint> {
	return opt(value(tuple, variable), WGSPoint.from);
}

function value(tuple: Tuple, name: string): Optional<string> {
	return opt(tuple[variable(name)], lexical);
}
