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
 * Embedding vectors.
 *
 * Incubates vector utilities missing from `@grafctory/llms/vectors`, until they move upstream.
 *
 * @module
 */

import { immutable } from "@grafctory/core/values";
import type { Vector } from "@grafctory/llms/vectors";


/**
 * Normalises a vector to unit length.
 *
 * Scales a vector so that its Euclidean norm is 1, preserving its direction: cosine distances are unaffected, and
 * every component falls in the `[-1, 1]` range `compress` accepts. Needed for embeddings that models return with
 * components outside that range.
 *
 * @param vector The vector to normalise
 *
 * @returns A vector with the direction of `vector` and a norm of 1
 *
 * @throws {@link !RangeError RangeError} If `vector` carries a non-finite component or has a zero norm, that is if it
 * is empty or all its components are 0
 */
export function normalise(vector: Vector): Vector {

	if ( !vector.every(Number.isFinite) ) {
		throw new RangeError("non-finite vector components");
	}

	const norm = Math.hypot(...vector);

	if ( norm === 0 ) {
		throw new RangeError("zero-length vector");
	}

	return immutable(vector.map(component => component/norm));

}
