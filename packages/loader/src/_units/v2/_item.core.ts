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

import { reference } from "@grafctory/blue/reference";
import { multiple, resource } from "@grafctory/blue/resource";
import { opt, type Optional } from "@grafctory/core";
import { createStore } from "@grafctory/data-store";
import { service } from "@grafctory/gear";
import type { Reference } from "@grafctory/qest/state";
import { model } from "@kxta/blue/index.js";
import { randomUUID } from "node:crypto";
import { ItemClaim } from "./_item.js";


const entry = `urn:uuid:${randomUUID()}`;

const shape = resource({ claims: multiple(reference(ItemClaim)) });


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export async function listClaims(source: Reference): Promise<readonly Reference[]> {

	return opt(await service(createStore).lookup({
		virtual: true,
		entry,
		shape,
		model: { claims: { id: {}, "?source": [source] } } // !!! DSL
	}), ({ claims = [] }) => claims.map(({ id }) => id), []);

}

export async function lookupClaim(entry: Reference): Promise<Optional<ItemClaim>> {

	return service(createStore).lookup({
		entry,
		shape: ItemClaim,
		model: model(ItemClaim)
	});

}

export async function insertClaim(entry: Reference, state: Omit<ItemClaim, "id" | "asserted">): Promise<void> {

	await service(createStore).insert({
		entry,
		shape: ItemClaim,
		state: { ...state, asserted: new Date().toISOString() }
	});

}

export async function removeClaim(entry: Reference): Promise<void> {

	await service(createStore).delete({
		entry,
		shape: ItemClaim
	});

}
