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

import { base, Dataset } from "@ec2u/data-shared";
import { Pipelines, pipelines } from "@ec2u/data-shared/pipelines/index.js";
import { Resources } from "@ec2u/data-shared/resources/index.js";
import { lexicon } from "@ec2u/data-shared/vocabularies/index.js";
import { type Endpoints, getShapeId } from "@kxta/tile-api";
import { Markdown } from "@grafctory/clay-markdown";
import { Button } from "@grafctory/clay-widgets/button";
import { Empty } from "@grafctory/clay-widgets/empty";
import { Icon } from "@grafctory/clay-widgets/icon";
import { Infobox } from "@grafctory/clay-widgets/infobox";
import { Link } from "@grafctory/clay-widgets/link";
import { useAnnex, useRoute, useRouter } from "@grafctory/clay/router";
import { isNumber, isObject, isOptional, isString, opt, type Optional } from "@grafctory/core";
import { by, locale } from "@grafctory/core/order";
import { internalize } from "@grafctory/core/resource";
import { details, summary } from "@grafctory/core/strings";
import { useCollection } from "@grafctory/tile/collection";
import { useMembers } from "@grafctory/tile/members";
import { useResource } from "@grafctory/tile/resource";
import { date } from "@grafctory/tile/types/date";
import { integer } from "@grafctory/tile/types/integer";
import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { endpoints } from "../../pages/api/_.js";
import { Failure } from "../failure.js";
import { Page } from "../page.js";
import { Counts } from "./counts.js";
import { address, links } from "./links.js";


const MetaAnnex = "meta";

/**
 * The route of the catalogue listing the pipelines, root-relative as the routes of the other catalogues.
 */
const PipelinesRoute = internalize(base, pipelines.id);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * The dataset metadata the client presents a dataset with, as exported by the module of each dataset catalogue.
 */
export type About = {

	/**
	 * The address of the dataset, which is also the route of the catalogue listing its resources.
	 */
	readonly route: string

	/**
	 * The name the dataset is headed and titled with.
	 */
	readonly label: string

	/**
	 * The glyph standing for the dataset, shown where there is nothing else to show.
	 */
	readonly glyph: ComponentChildren

};


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a link to the introduction to a dataset.
 *
 * Leads to the page introducing the dataset listed by a catalogue, at the catalogue route carrying the `;meta` annex,
 * as `/universities/;meta` or `/;meta` for the hub catalogue, an address of its own the reader may bookmark.
 *
 * @param options The link configuration
 *
 * @returns The link
 */
export function DatasetLink({

	href

}: {

	/**
	 * The route of the catalogue listing the resources of the dataset.
	 */
	href: string

}) {

	return <Link href={`${href};${MetaAnnex}`} title={"Dataset Metadata"}><Icon.Certificate/></Link>;

}


/**
 * Creates a link leading a catalogue from its data to the introduction to its dataset, or back.
 *
 * Leads from the data to the same route with the `;meta` annex, and back to the plain route, where the catalogue
 * recovers from its stored state the filters it showed before the switch, as the annexed route leaves them behind.
 *
 * @returns The link to the view not shown
 */
export function DatasetLinks() {

	const route = useRoute();
	const annex = useAnnex();

	return annex === MetaAnnex
		? <Link href={route} title={"Data"}><Icon.Eye/></Link>
		: <Link href={`${route};${MetaAnnex}`} title={"Dataset Metadata"}><Icon.Certificate/></Link>;

}


/**
 * Creates the introduction to the dataset listed by a catalogue.
 *
 * Shows what the dataset holds, the terms it is published under and the API endpoints serving it, each linked to the
 * documentation of its shape, at the catalogue route carrying the `;meta` annex, where {@link DatasetLinks} leads back
 * to the listed data.
 *
 * @param options The view configuration
 *
 * @returns The dataset page
 */
export function DatasetPage({

	about: {
		route: href,
		label,
		glyph
	},

	models

}: {

	/**
	 * The metadata of the dataset to be introduced.
	 */
	about: About

	/**
	 * The route of the API documentation, under which the page documenting the shape each endpoint serves is linked.
	 */
	models: string

}) {

	const router = useRouter();


	const resource = useResource({

		entry: href,
		shape: Dataset,

		model: {

			title: {},
			description: {},

			created: {},
			issued: {},
			modified: {},

			publisher: { id: {}, label: {} },
			source: { id: {} },

			rights: {},
			license: { id: {}, label: {} },
			accessRights: {}

		}

	});

	const resources = useMembers(useCollection({

		entry: "/resources/",
		shape: Resources,

		scope: { "?dataset": [href] }

	}), { model: BreakdownModel });

	const feeders = useCollection({

		entry: "/pipelines/",
		shape: Pipelines,
		field: "resources",

		scope: { "?targets": [href] }

	});

	const pipelines = useMembers(feeders, { model: BreakdownModel });


	const title = resource({

		blank: label,
		error: label,

		ready: ({ state }) => state.title

	});


	useEffect(() => router({ title }), [title]);


	return <Page

		head={title}
		menu={resource({

			error: ({ reload }) => <Button icon={<Icon.Reload/>} title={"Reload"} onClick={reload}/>

		}, <DatasetLinks/>)}

		tray={resource({

			ready: ({ state: { created, issued, modified } }) => <>

				<Infobox>{[

				{
					Created: opt(created, value => date.format(value)),
					Published: opt(issued, value => date.format(value)),
					Modified: opt(modified, value => date.format(value))
				},

				{
					Endpoints: opt(served(href), routes => <ul>{routes.map(([route, shape]) => <li key={route}>{
						opt(getShapeId(endpoints, lexicon, shape), id => <Link href={`${models}${id}`}>{route}</Link>) ?? route
					}</li>)}</ul>)
				}

			]}</Infobox>

				{resources({
					ready: ({ state: resources }) => pipelines({
						ready: ({ state: pipelines }) => <Breakdown catalogue={href} resources={resources} pipelines={pipelines}/>
					})
				})}

			</>

		})}

	>{resource({

		blank: () => <Empty look={"subtle"}>{glyph}</Empty>,
		error: ({ state }) => <Failure problem={state}><Empty>{glyph}</Empty></Failure>,

		ready: ({ state: { description = "", publisher, source, rights, license = [], accessRights } }) => <>

			{opt(summary(description), brief => <Markdown>{brief}</Markdown>)}

			<Infobox wrap>{{

				Publisher: opt(publisher, ({ id, label }) => <Link href={id}>{label}</Link>),
				Copyright: rights,
				License: links(license),
				Source: opt(source, ({ id }) => address(id)),
				Access: opt(accessRights, text => <Markdown>{text}</Markdown>)

			}}</Infobox>

			{opt(details(description), more => <Markdown>{more}</Markdown>)}

		</>

	})}</Page>;

}


/**
 * Lists the API endpoints serving a dataset: the catalogue route itself and the routes of the resources under it.
 *
 * @param route The route of the catalogue listing the resources of the dataset
 *
 * @returns The endpoints serving the dataset, each with the shape it serves, in API order, or `undefined` if none
 */
function served(route: string): Optional<readonly (readonly [string, Endpoints[string]])[]> {

	const routes = Object.entries(endpoints).filter(([endpoint]) =>
		endpoint === route || endpoint.startsWith(route) && /^[:*]/.test(endpoint.slice(route.length))
	);

	return routes.length > 0 ? routes : undefined;

}

/**
 * The model of the breakdown of a collection by university, counting its members for each university they are
 * associated with, and for none.
 */
const BreakdownModel = {

	"university=university": {
		id: {},
		altLabel: {}
	},

	"size=count:": {}

};

/**
 * A row of the breakdown of a collection by university, counting the members associated with the university it names,
 * or with no university if it names none.
 */
type BreakdownRow = {

	readonly university?: {
		readonly id: string
		readonly altLabel: string
	}

	readonly size: number

};

/**
 * Checks if a value is a row of the breakdown of a collection by university.
 */
function isBreakdownRow(value: unknown): value is BreakdownRow {
	return isObject(value, {

		university: university => isOptional(university, university => isObject(university, {
			id: isString,
			altLabel: isString
		})),

		size: isNumber

	});
}

/**
 * Sets the resources of a dataset and the pipelines feeding it side by side, by university.
 *
 * Opens on the members associated with no university, if any, follows with each university, sorted by name, and closes
 * on the totals. Each university is linked to its page, and each count to the catalogue narrowed to what it counts.
 */
function Breakdown({

	catalogue,

	resources,
	pipelines

}: {

	/**
	 * The route of the catalogue listing the resources of the dataset.
	 */
	catalogue: string

	/**
	 * The breakdown of the resources of the dataset by university; rows of unexpected shape are skipped.
	 */
	resources: readonly unknown[]

	/**
	 * The breakdown of the pipelines feeding the dataset by university; rows of unexpected shape are skipped.
	 */
	pipelines: readonly unknown[]

}) {

	const resourceRows = resources.filter(isBreakdownRow);
	const pipelineRows = pipelines.filter(isBreakdownRow);

	// one entry for each university, wrapped, as sort moves bare undefined elements last without asking the comparator

	const universities = [...new Map([...resourceRows, ...pipelineRows].map(({ university }) =>
		[university?.id, { university }]
	)).values()].sort(by(({ university }) => university?.altLabel, locale())); // no university first, as locale() does

	const feeders = { targets: catalogue };

	return <Counts

		label={"University"}
		columns={["Resources", "Pipelines"]}

		rows={universities.map(({ university }) => {

			const owner = { university: university?.id ?? "null" }; // the null option matches members with no university

			return {

				key: university?.id ?? "",

				label: university === undefined
					? <Link href={"/"}>EC2U</Link>
					: <Link href={university.id}>{university.altLabel}</Link>,

				values: [
					count(size(resourceRows, university?.id), catalogue, owner),
					count(size(pipelineRows, university?.id), PipelinesRoute, { ...owner, ...feeders })
				]

			};

		})}

		total={[
			count(sum(resourceRows), catalogue, {}),
			count(sum(pipelineRows), PipelinesRoute, feeders)
		]}

	/>;

}

/**
 * Looks up the count a breakdown states for a university, or for no university if `id` is `undefined`.
 */
function size(rows: readonly BreakdownRow[], id: Optional<string>): number {
	return rows.find(({ university }) => university?.id === id)?.size ?? 0;
}

/**
 * Sums the counts of a breakdown.
 */
function sum(rows: readonly BreakdownRow[]): number {
	return rows.reduce((total, { size }) => total+size, 0);
}

/**
 * Renders a count as a link to the catalogue listing what it counts.
 *
 * @param value The count to be rendered
 * @param href The route of the catalogue
 * @param query The criteria narrowing the catalogue to the members counted
 *
 * @returns A link to the catalogue narrowed by `query`, or the plain count if it is zero, as the catalogue would list
 *   nothing
 */
function count(value: number, href: string, query: { readonly [name: string]: string }): ComponentChildren {
	return value === 0 ? integer.format(value) : <Link href={href} query={query}>{integer.format(value)}</Link>;
}
