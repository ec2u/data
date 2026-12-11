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

import { opt, type Optional, type Value } from "@grafctory/core";
import { digest } from "@grafctory/mime-json";


/**
 * Checks whether two JSON values have the same content.
 *
 * Tells whether a value about to be stated again differs from the one stated last, either of them possibly missing.
 * Values match whenever their {@link digest} does: object members may come in any order, array items may not.
 *
 * @param x The first value, if any
 * @param y The second value, if any
 *
 * @returns true if both values are missing, or both are present with the same content; false otherwise
 */
export function isSame(x: Optional<Value>, y: Optional<Value>): boolean {

	return opt(x, digest) === opt(y, digest);

}
