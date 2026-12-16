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

import { boolean } from "@grafctory/blue/boolean";
import { reference } from "@grafctory/blue/reference";
import { id, optional, required, resource } from "@grafctory/blue/resource";
import { string, timestamp } from "@grafctory/blue/string";
import type { State } from "@grafctory/blue/value";
import { base } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import type { Reference } from "@grafctory/qest/state";
import * as uuid from "uuid";


export type Take = State<typeof Take>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Take() {
	return resource({

		class: base.Take,

		name: "Resource Take",
		description: dedent`
			Partial view of a resource, recorded by a single pipeline at a given time.
		`

	}, {

		id: id(),


		preferred: optional(boolean, {

			name: "Preferred Take",
			description: dedent`
				Whether the take is preferred over the other takes attributed to the same resource.
			`

		}),

		generated: optional(boolean, {

			name: "AI-Generated Take",
			description: dedent`
				Whether the take was wholly or partially produced by AI tools.
			`

		}),


		recorded: optional(timestamp, {

			name: "Recording Time",
			description: dedent`
				UTC timestamp at which the take was recorded; absent from a retracted take.
			`

		}),

		fragment: required(string, {

			name: "Take Content",
			description: dedent`
				Partial view of the resource, serialised as JSON.
			`

		}),


		source: required(reference, {

			name: "Producing Pipeline",
			description: dedent`
				Pipeline producing the take.
			`

		}),

		target: optional(reference, {

			name: "Target Resource",
			description: dedent`
				Resource the take is a partial view of, common to all the takes describing it.
			`

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function getTakeId(source: Reference, key: string): Reference {

	return `urn:uuid:${uuid.v3(`${source} ${key}`, uuid.v3.URL)}`;

}
