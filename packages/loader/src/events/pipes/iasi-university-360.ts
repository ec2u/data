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

import { iasi } from "@ec2u/data-shared/index.core.js";
import { organizations } from "@ec2u/data-shared/organizations/index.js";
import { immutable } from "@grafctory/core/values";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { fork, map } from "@grafctory/flow/tasks";
import { html, link, xpath } from "@grafctory/mime-xml";
import { crawl, fetch } from "@grafctory/data-url";
import { reject } from "@grafctory/http/reject";
import { execute } from "../../index.core.js";
import { sync } from "../sinks/sync.js";


const Pipeline = "/events/iasi-university-360";

const concurrency = 10; // the number of index pages read at the same time from the source site

const Publisher = immutable({

	id: "https://360.uaic.ro/blog/category/evenimente/",

	dataset: organizations.id,
	university: iasi.id,

	label: "University of Iasi / 360 Events",
	prefLabel: "University of Iasi / 360 Events"

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

if ( import.meta.main ) {
	execute(IasiUniversity360);
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export async function IasiUniversity360() {

	return pipe(
		(items(Publisher.id))
		(crawl(
			fork(concurrency, urls => pipe(
				items(urls)
				(fetch(reject()))
				(html())
				(xpath())
			)),
			path => pipe(
				items(path("//div[@class='archive-pagination']/a[contains(@class,'page-numbers')]/@href"))
				(map(link))
			),
			path => pipe(
				items(path("//article[contains(@class, 'category-evenimente')]/h2[@class='entry-title']/a[@rel='bookmark']/@href"))
				(map(link))
			)
		))
		(sync({
			pipeline: Pipeline,
			publisher: Publisher
		}))
	);

}
