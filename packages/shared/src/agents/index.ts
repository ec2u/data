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

import { base, Dataset, EC2U, ec2u, licenses } from "@ec2u/data-shared";
import { Resource } from "@ec2u/data-shared/resources/index.js";
import { reference } from "@grafctory/blue/reference";
import { multiple, nonempty, required, resource } from "@grafctory/blue/resource";
import type { State } from "@grafctory/blue/value";
import { resolve } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import type { Reference } from "@grafctory/qest/state";


export const agents = immutable({

	id: resolve(base, "/agents/"),

	dataset: base,

	label: "EC2U Agents",

	title: { en: "EC2U Software Agents" },
	alternative: { en: "EC2U Agents" },
	description: { en: "Automated processes feeding the datasets of the EC2U Knowledge Hub." },

	publisher: EC2U,

	rights: "Copyright © 2026 EC2U Alliance",
	license: [licenses.CCBYNCND40.id],

	created: "2026-12-14"

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type Agent = State<typeof Agent>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Agents() {
	return resource(Dataset, {

		name: agents.alternative,
		description: agents.description

	}, {

		resources: multiple(reference(Agent))

	});
}

export function Agent() {
	return resource(Resource, {

		space: ec2u,
		class: ec2u.Agent,

		name: "EC2U Agent",
		description: dedent`
			Automated process feeding datasets of the EC2U Knowledge Hub, from a data source or from stored data.
		`

	}, {

		dataset: required(reference(resource(Dataset, { hasValue: [agents.id] }))),

		targets: nonempty(reference(Dataset), {

			forward: ec2u.target,
			reverse: ec2u.agent,

			name: "Target Datasets",
			description: dedent`
				Datasets the agent feeds.
			`

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Identifies an agent.
 *
 * @param code The code naming the agent, unique among all agents whatever the datasets they target
 *
 * @returns The identifier of the agent named `code`
 */
export function getAgentId(code: string): Reference {

	return resolve(agents.id, encodeURIComponent(code));

}
