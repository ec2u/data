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

import { coimbra } from "@ec2u/data-shared/index.core.js";
import { organizations } from "@ec2u/data-shared/organizations/index.js";
import { immutable } from "@grafctory/core/values";
import { pipe } from "@grafctory/flow";
import { items, range } from "@grafctory/flow/feeds";
import { flat, fork, map } from "@grafctory/flow/tasks";
import { jpath, json, number, string } from "@grafctory/mime-json";
import { crawl, fetch } from "@grafctory/data-url";
import { reject } from "@grafctory/http/reject";
import { execute } from "../../index.core.js";
import { sync } from "../sinks/sync.js";


const Pipeline = "/events/coimbra-university";

const Search = "https://content.fw.uc.pt/v1/agenda/events/search";
const Events = "https://agenda.coimbra.pt/event";

const Publisher = immutable({

	id: "https://www.uc.pt/dri/noticias/eventos",

	dataset: organizations.id,
	university: coimbra.id,

	label: "Coimbra Agenda",
	prefLabel: "Coimbra Agenda"

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

if ( import.meta.main ) {
	execute(CoimbraUniversity);
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export async function CoimbraUniversity() {

	return pipe(
		(items(Search))
		(crawl(
			fork(10, urls => pipe(
				items(urls)
				(fetch(reject()))
				(json({ lenient: true }))
				(jpath())
			)),
			path => pipe(
				items(path("pagination.total_pages"))
				(map(number))
				(flat(map(total => range(2, total+1))))
				(map(index => `${Search}?page=${index}`))
			),
			path => pipe(
				items(path("events.*.key"))
				(map(string))
				(map(key => `${Events}/${key}`))
			)
		))
		(sync({
			pipeline: Pipeline,
			publisher: Publisher
		}))
	);

}
