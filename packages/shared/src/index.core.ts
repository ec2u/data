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

import { dictionary } from "@grafctory/blue/dictionary";
import { id, multiple, optional, required, resource } from "@grafctory/blue/resource";
import { iri, markdown, text } from "@grafctory/blue/string";
import { union } from "@grafctory/blue/union";
import type { State } from "@grafctory/blue/value";
import { assert, isDefined } from "@grafctory/core";
import { unique } from "@grafctory/core/arrays";
import type { Tag } from "@grafctory/core/language";
import { createNamespace, resolve } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import type { Reference } from "@grafctory/qest/state";
import { geo, WGSPoint } from "@kxta/open/geo.js";


export const LabelLength = 100;
export const CommentLength = 500;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export const EC2U = "https://ec2u.eu/"; // the EC2U Alliance organization
export const base = "https://data.ec2u.eu/"; // the EC2U Knowledge Hub id space

export const ec2u = createNamespace(resolve(base, "terms#"), [

	"Dataset",
	"Resource",

	"University",
	"Unit",
	"Program",
	"Course",
	"Offering",
	"Document",
	"Event",

	"Organization",
	"Person",

	"Taxonomy",
	"Concept",
	"Agent",

	"generated",
	"harvested",
	"dataset",
	"university",

	"agent",
	"target",

	"inception",
	"students",
	"city",
	"country",

	"inProgram",
	"term",
	"year",

	"version",

	// !!! legacy pipelines

	"Page",

	"source",
	"digest",
	"fetched",
	"crawled",
	"embedding"

]);

export const rdf = createNamespace("http://www.w3.org/1999/02/22-rdf-syntax-ns#", [

	"type",

	"langString"

]);

export const rdfs = createNamespace("http://www.w3.org/2000/01/rdf-schema#", [

	"label",
	"comment",

	"isDefinedBy",
	"seeAlso",

	"member"

]);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export const coimbra = immutable({
	id: resolve(base, "/universities/coimbra"),
	domain: "uc.pt",
	locale: "pt",
	zone: "Europe/Lisbon",
	color: "#228B22"
});

export const iasi = immutable({
	id: resolve(base, "/universities/iasi"),
	domain: "uaic.ro",
	locale: "ro",
	zone: "Europe/Bucharest",
	color: "#00A1C9"
});

export const jena = immutable({
	id: resolve(base, "/universities/jena"),
	domain: "uni-jena.de",
	locale: "de",
	zone: "Europe/Berlin",
	color: "#A6935F"
});

export const linz = immutable({
	id: resolve(base, "/universities/linz"),
	domain: "jku.at",
	locale: "de",
	zone: "Europe/Vienna",
	color: "#7D828C"
});

export const pavia = immutable({
	id: resolve(base, "/universities/pavia"),
	domain: "unipv.it",
	locale: "it",
	zone: "Europe/Rome",
	color: "#A6223C"
});

export const poitiers = immutable({
	id: resolve(base, "/universities/poitiers"),
	domain: "univ-poitiers.fr",
	locale: "fr",
	zone: "Europe/Paris",
	color: "#153142"
});

export const salamanca = immutable({
	id: resolve(base, "/universities/salamanca"),
	domain: "usal.es",
	locale: "es",
	zone: "Europe/Madrid",
	color: "#D22020"
});

export const turku = immutable({
	id: resolve(base, "/universities/turku"),
	domain: "utu.fi",
	locale: "fi",
	zone: "Europe/Helsinki",
	color: "#004A43"
});

export const umea = immutable({
	id: resolve(base, "/universities/umea"),
	domain: "umu.se",
	locale: "sv",
	zone: "Europe/Stockholm",
	color: "#006699"
});


export const partners = immutable(Object.fromEntries([
	coimbra,
	iasi,
	jena,
	linz,
	pavia,
	poitiers,
	salamanca,
	turku,
	umea
].map(partner =>
	[partner.id, partner]
)));

export const languages = immutable(unique([
	"en", ...Object.values(partners).map(({ locale }) => locale)
]));

export const licenses = immutable({

	CCBYNCND40: {

		id: "https://creativecommons.org/licenses/by-nc-nd/4.0/",

		label: "CC BY-NC-ND 4.0",
		comment: { en: "Creative Commons Attribution-NonCommercial-NoDerivatives 4.0 International" }

	}

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const coverage = dedent`
	> [!WARNING]
	> The copyright and licence stated for this dataset cover its catalogue records only. The content those records
	> describe is gathered from external sources and remains subject to the rights of its original publishers: follow
	> the source link of each resource to check those rights before reusing its content. See the
	> [Legal Notice](/about/legal/#content) for details.
`;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type Partner = {

	readonly id: Reference
	readonly domain: string // internet domain, as in the university home page
	readonly locale: Tag
	readonly zone: string // !!! type
	readonly color: string // brand colour, in hex notation

}

export type Entity = State<typeof Entity>
export type Place = State<typeof Place>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Entity() {
	return resource({

		space: rdfs,

		name: "RDFS Entity",
		description: "A resource annotated with the RDF Schema properties for labels, comments and related resources."

	}, {

		id: id(),

		label: required(union(
			text({
				maxLength: LabelLength
			}),
			dictionary(text({ maxLength: LabelLength }), {
				uniqueLang: true,
				hasLanguage: ["en"]
			})
		), {

			description: "Human-readable name identifying the entity."

		}),

		comment: optional(dictionary(markdown({ maxLength: CommentLength }), {

			uniqueLang: true,
			hasLanguage: ["en"]

		}), {

			description: "Human-readable account of the entity."

		}),

		isDefinedBy: optional(iri, {

			description: "Specification formally defining the entity or its data model."

		}),

		seeAlso: multiple(iri, {

			description: "Further resources describing the same entity."

		})

	});
}

export function Place() {
	return resource(Entity, WGSPoint, {

		space: geo,

		name: "Geo Place",
		description: "A geographic location identified by its WGS84 coordinates."

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function getPartner(id: Reference) {

	return assert(partners[id], isDefined, `unknown university <${id}>`);

}

/**
 * Describes a dataset of harvested resources.
 *
 * The description is the summary followed, as a separate paragraph, by a warning scoping the copyright and licence of
 * the dataset to its catalogue records, so that the rights statement travels with the dataset and is never read as
 * covering the content it catalogues.
 *
 * @param summary The one-paragraph description of the dataset
 *
 * @returns `summary` followed by the warning on the scope of the copyright and licence of the dataset
 */
export function harvested(summary: string): string {
	return `${summary}\n\n${coverage}`;
}
