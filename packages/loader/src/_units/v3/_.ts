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
import { id, multiple, optional, required, resource } from "@grafctory/blue/resource";
import { string, timestamp } from "@grafctory/blue/string";
import type { Delta, Draft, State } from "@grafctory/blue/value";
import { opt, type Optional } from "@grafctory/core";
import { base } from "@grafctory/core/resource";
import { dedent } from "@grafctory/core/strings";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import type { Reference } from "@grafctory/qest/state";
import * as uuid from "uuid";


export type Take = State<typeof Take>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Take() {
	return resource({

		class: base.Take,

		name: "Resource Take",
		description: dedent`
			Partial view of a resource, as recorded by a single pipeline.
		`

	}, {

		id: id(),


		preferred: optional(boolean, {

			name: "Preferred Take",
			description: dedent`
				Whether the take is preferred over the other takes attributed to the same target resource.
			`

		}),

		generated: optional(boolean, {

			name: "AI-Generated Take",
			description: dedent`
				Whether the take must be flagged to readers as wholly or partially AI-generated.
			`

		}),


		recorded: required(timestamp, {

			name: "Recording Time",
			description: dedent`
				UTC timestamp at which the take was recorded.
			`

		}),

		composed: optional(timestamp, {

			name: "Composition Time",
			description: dedent`
				UTC timestamp at which the take was composed into its target resource; absent until then.
			`

		}),


		fragment: optional(string, {

			name: "Resource Fragment",
			description: dedent`
				Partial description the take states for its target resource, as JSON; absent from a retracted take.
			`

		}),

		identity: multiple(string, {

			name: "Resource Identity",
			description: dedent`
				Normalised identifiers the take states for its target resource.
			`

		}),

		embedding: optional(string, {

			name: "Resource Embedding",
			description: dedent`
				Semantic embedding the take states for its target resource, in compressed textual form.
			`

		}),


		source: required(reference, {

			name: "Recording Pipeline",
			description: dedent`
				Pipeline that recorded the take.
			`

		}),

		target: optional(reference, {

			name: "Target Resource",
			description: dedent`
				Resource the take is a partial view of; absent until the take is attributed.
			`

		})

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function getTakeId(source: Reference, key: string): Reference {

	return `urn:uuid:${uuid.v3(`${source} ${key}`, uuid.v3.URL)}`;

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Reads the fragment stored for a take, absent if the take was retracted.
 *
 * @returns A promise resolving to the stored state of `take`, or to `undefined` if it was never recorded
 */
export async function lookupTake(take: Reference): Promise<Optional<Pick<Take, "fragment">>> {

	return service(createStore).lookup({
		entry: take,
		shape: Take,
		model: { fragment: {} }
	});

}

/**
 * Reads the takes of a pipeline still stating a fragment, leaving out those already retracted.
 */
export async function listTakes(source: Reference): Promise<readonly Reference[]> {

	return opt(await service(createStore).lookup({
		virtual: true,
		entry: `urn:uuid:${crypto.randomUUID()}`,
		shape: resource({ takes: multiple(reference(Take)) }),
		model: { takes: { id: {}, fragment: {}, "?source": [source] } } // !!! DSL
	}), ({ takes = [] }) => takes.flatMap(({ id, fragment }) => fragment === undefined ? [] : [id]), []);

	// !!! leave retracted takes out in the query, once it can match a missing fragment (grafctory/qest#26)

}

/**
 * Records a take for the first time, stamping its recording time.
 */
export async function insertTake(take: Reference, state: Omit<Draft<typeof Take>, "id" | "recorded">): Promise<void> {

	await service(createStore).insert({
		entry: take,
		shape: Take,
		state: { ...state, id: take, recorded: new Date().toISOString() }
	});

}

/**
 * Changes the members of a take stated in `state`, stamping its recording time and keeping the others as stored.
 */
export async function mutateTake(take: Reference, state: Omit<Delta<typeof Take>, "id" | "recorded">): Promise<void> {

	await service(createStore).mutate({
		entry: take,
		shape: Take,
		state: { ...state, recorded: new Date().toISOString() }
	});

}
