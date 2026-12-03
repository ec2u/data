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

import { umea } from "@ec2u/data-shared/index.core.js";
import { organizations } from "@ec2u/data-shared/organizations/index.js";
import { immutable } from "@grafctory/core/values";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { flat, map } from "@grafctory/flow/tasks";
import { html, link, xpath } from "@grafctory/mime-xml";
import { fetch } from "@grafctory/data-url";
import { reject } from "@grafctory/http/reject";
import { execute } from "../../index.core.js";
import { sync } from "../sinks/sync.js";


const Pipeline = "/events/umea-university";

const Publisher = immutable({

	id: "https://www.umu.se/en/events/",

	dataset: organizations.id,
	university: umea.id,

	label: "Umeå University / Events",
	prefLabel: "Umeå University / Events"

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

if ( import.meta.main ) {
	execute(UmeaUniversity);
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export async function UmeaUniversity() {

	return pipe(
		(items(Publisher.id))
		(fetch(reject()))
		(html())
		(xpath())
		(flat(map(path => pipe(
			items(path("//a[@class='eventlink']/@href"))
			(map(link))
		))))
		(sync({
			pipeline: Pipeline,
			publisher: Publisher
		}))
	);

}
