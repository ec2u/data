/*
 * Copyright © 2026 Metreeca srl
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

/**
 * Incubated resource shape tools.
 *
 * @module
 */

import { getShapeProperties, type ResourceShape } from "@grafctory/blue/resource";
import type { State } from "@grafctory/blue/value";
import type { Lazy } from "@grafctory/core";


// !!! factor from gate too


/**
 * Creates a model retrieving every property of a shape.
 *
 * The model follows the shape, so a property added to it later is retrieved with no change to the code reading it.
 *
 * @typeParam S The type of `shape`, fixing the members of the model
 *
 * @param shape The resource shape to retrieve, possibly deferred to break definition cycles
 *
 * @returns A model naming every property of `shape`, each as an atomic placeholder
 */
export function model<S extends Lazy<ResourceShape>>(shape: S): { readonly [K in keyof State<S>]-?: {} } {

	return Object.fromEntries(Object.keys(getShapeProperties(shape)).map(key => [key, {}])) as {
		readonly [K in keyof State<S>]-?: {} // ;(cast) keys read off the shape at runtime
	};

}
