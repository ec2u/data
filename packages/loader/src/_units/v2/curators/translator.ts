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

import type { Feed } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import type { Reference } from "@grafctory/qest/state";


/**
 * Creates the curation step translating the localised texts of research units.
 *
 * @returns A feed of the identifiers of the claims stated or changed with the translations
 */
export function Translator(): Feed<Reference> {

	return items([]); // !!! stub

}
