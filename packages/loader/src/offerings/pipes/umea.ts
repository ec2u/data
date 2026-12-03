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

import { offerings } from "@ec2u/data-shared/offerings/index.js";
import { resolve } from "@grafctory/core/resource";
import { type Feed, pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { flat, map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { createVault } from "@grafctory/gear/vault";
import { fetch } from "@grafctory/data-url";
import { reject } from "@grafctory/http/reject";
import { execute } from "../../index.core.js";
import { crawl, type Lead } from "../sinks/crawl.js";
import type { Draft } from "../sinks/sync.js";
import { leads } from "./umea.core.js";


const Pipeline = "/offerings/umea";

const Source = resolve(offerings.id, "umea");

const DataURL = "base-offerings-umea-url";


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

if ( import.meta.main ) {
	await execute(Umea);
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Harvests the programs and courses listed by the Umeå study catalogue.
 *
 * Asks the search API behind the catalogue for every program and every course page it lists, then crawls the pages,
 * extracting each offering by model. A listing that fails to load yields no leads, so the run retracts nothing on the
 * strength of it and fails on the retraction floor instead, leaving the stored offerings in place.
 *
 * @returns A promise resolving to a tally of what the run did
 */
export async function Umea() {

	const url = await service(createVault)(DataURL);

	return pipe(
		(flat(items([
			listing(url, "program", "program"),
			listing(url, "kurs", "course")
		])))
		(crawl(Source, {
			pipeline: Pipeline
		}))
	);

}


/**
 * Lists the pages the search API advertises under a content label.
 */
function listing(url: string, label: string, kind: Draft["kind"]): Feed<Lead> {
	return pipe(
		(items([new Request(url, {

			method: "POST",

			headers: {
				"Content-Type": "application/json",
				"Accept": "application/json"
			},

			body: JSON.stringify({
				Query: "",
				Skip: "0",
				Take: "10000",
				QueryPrefix: "hepp",
				Filters: [
					{ Type: 2, Value: "1305560umucms,1305559umucms" },
					{ Type: 5, Name: "contentlabel", Value: label }
				]
			})

		})]))
		(fetch(reject()))
		(flat(map(async response => leads(await response.json(), kind))))
	);
}
