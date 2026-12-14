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

import { datasets, Datasets } from "@ec2u/data-shared";
import { createStore, delta, settle } from "@grafctory/data-store";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { map } from "@grafctory/flow/tasks";
import { bind, executor, service } from "@grafctory/gear";
import { gcp } from "@grafctory/gear-gcp";
import { createGCPVault } from "@grafctory/gear-gcp/secrets";
import { createCache, createFileCache } from "@grafctory/gear/cache";
import { getPackage, getPath } from "@grafctory/gear/space";
import { createVault } from "@grafctory/gear/vault";
import { createFetch } from "@grafctory/http";
import { basic } from "@grafctory/http/basic";
import { cache } from "@grafctory/http/cache";
import { createSPARQLStore } from "@grafctory/keep-sparql";
import { createGoogleAI } from "@grafctory/llms-google";
import { validate } from "@grafctory/mime-jsonld";
import { log } from "@grafctory/tape";
import { createRDF4JRepository } from "@grafctory/wire-sparql-rdf4j";
import { minute } from "@kxta/core/temporal.js";
import { Metadata as pipelines } from "./pipelines/index.core.js";
import { Metadata as courses } from "./courses/index.core.js";
import { Metadata as documents } from "./documents/index.core.js";
import { Metadata as events } from "./events/index.core.js";
import { Metadata as organizations } from "./organizations/index.core.js";
import { Metadata as persons } from "./persons/index.core.js";
import { Metadata as programs } from "./programs/index.core.js";
import { Metadata as taxonomies } from "./taxonomies/index.core.js";
import { Metadata as units } from "./units/index.core.js";
import { Metadata as universities } from "./universities/index.core.js";


const environment = process.env.DATA_ENVIRONMENT || "edge"; // !!! align default to branch


log({ // installed packages log nothing by default, hiding refused fetches and refused retractions in the cloud
	"@grafctory": "warning"
});


export const execute = executor(
	bind(getPath, () => gcp.cloud
		? getPath()
		: getPackage(import.meta.dirname)
	),
	bind(createVault, createGCPVault),
	bind(createCache, createFileCache),
	bind(createFetch, () => gcp.cloud ? createFetch() : createFetch(cache({ // replays pages across local reruns
		ttl: 60*minute,
		store: service(createCache),
		avoid: "https://docs.google.com/**",
		force: "https://www.umu.se/**"
	}))),
	bind(createStore, async () => createSPARQLStore(createRDF4JRepository({
		server: "https://graphdb.ec2u.net",
		repository: `data-${environment}`,
		fetch: createFetch(basic(
			await service(createVault)(`${environment}-gdb-loader-usr`),
			await service(createVault)(`${environment}-gdb-loader-pwd`)
		))
	}), {
		scope: {
			stats: true,
			depth: Infinity,
			limit: Infinity
		}
	})),
	bind(createGoogleAI, async () => createGoogleAI({
		vertexai: true,
		project: await gcp.project,
		location: "eu",
		labels: { origin: gcp.cloud ? "cloud" : "local", environment },
		httpOptions: {
			timeout: 2*minute // well above any genuine call, so a hung request fails its page, not the run
		}
	}))
);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

if ( import.meta.main ) {
	await execute(() => Promise.all([
		Metadata(),
		pipelines(),
		organizations(),
		persons(),
		universities(),
		units(),
		programs(),
		courses(),
		documents(),
		events(),
		taxonomies()
	]));
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export async function Metadata() {

	return pipe(
		(items([datasets]))
		(validate(Datasets))
		(map(dataset => delta(datasets.id, Datasets, dataset)))
		(settle({ atomic: true }))
	);

}
