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

import { base, Entity } from "@ec2u/data-shared";
import { Unit } from "@ec2u/data-shared/units/index.js";
import { reference } from "@grafctory/blue/reference";
import { id, required, resource } from "@grafctory/blue/resource";
import { string } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { createNamespace, resolve } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";


/**
 * The terms unit reports are stated with, private to the units pipeline as only composed units are published.
 */
export const terms = createNamespace(resolve(base, "terms#"), [

	"UnitReport",
	"Agent",

	"unit",
	"agent",
	"authority",
	"fragment"

]);


/**
 * A unit as one data source describes it.
 *
 * Holds whatever members of the published unit the source states, none of them required; the composed unit alone is
 * checked against the unit shape.
 */
export type UnitFragment = Partial<Omit<State<typeof Unit>, "id">>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Partial description of a research unit, as stated by a single data source.
 *
 * Reports referencing the same unit are what the unit is composed from.
 */
export function UnitReport() {
	return resource({

		space: terms,
		class: terms.UnitReport,

		name: "Unit Report",
		description: "Partial description of a research unit, as stated by a single data source."

	}, {

		id: id(),

		unit: required(reference(Unit), {

			name: "Research Unit",
			description: "Research unit the description applies to."

		}),

		agent: required(reference(Agent), {

			name: "Discovery Agent",
			description: "Discovery agent stating the description."

		}),

		authority: required(string("primary", "secondary", "derived"), {

			name: "Source Authority",
			description: dedent`
				Standing of the source the reported facts are taken from.

				- \`primary\`: taken from an official record of the unit, kept by its university or by a public body
				- \`secondary\`: taken from a source describing the unit without being an official record of it
				- \`derived\`: produced from other descriptions of the unit
			`

		}),

		fragment: required(string, {

			name: "Partial Unit",
			description: "Unit members stated by the data source, serialised as JSON."

		})

	});
}

/**
 * Discovery agent stating partial descriptions of resources.
 */
export function Agent() { // !!! name
	return resource(Entity, {

		space: terms,
		class: terms.Agent,

		name: "Discovery Agent",
		description: "Discovery agent stating partial descriptions of resources."

	});
}
