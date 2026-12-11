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

import { createHash } from "node:crypto";


/**
 * Derives a UUID from a name.
 *
 * The same name always yields the same UUID, while different names yield different ones but for a negligible chance.
 *
 * @param name The name to derive the UUID from
 *
 * @returns A UUID drawn from a SHA-256 digest of `name`
 */
export function uuid(name: string): string {

	return createHash("sha256")
		.update(name)
		.digest("hex")
		.slice(0, 32)
		.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

}
