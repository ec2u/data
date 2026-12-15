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

import { base, Dataset, EC2U, licenses, Pipeline } from "@ec2u/data-shared";
import { reference } from "@grafctory/blue/reference";
import { multiple, resource } from "@grafctory/blue/resource";
import type { State } from "@grafctory/blue/value";
import { resolve } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";


export const pipelines = immutable({

	id: resolve(base, "/pipelines/"),

	dataset: base,

	label: "EC2U Pipelines",

	title: { en: "EC2U Data Pipelines" },
	alternative: { en: "EC2U Pipelines" },
	description: { en: "Automated processes feeding the datasets of the EC2U Knowledge Hub." },

	publisher: EC2U,

	rights: "Copyright © 2026 EC2U Alliance",
	license: [licenses.CCBYNCND40.id],

	created: "2026-12-14"

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type Pipeline = State<typeof Pipeline>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Pipelines() {
	return resource(Dataset, {

		name: pipelines.alternative,
		description: pipelines.description

	}, {

		resources: multiple(reference(Pipeline))

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
