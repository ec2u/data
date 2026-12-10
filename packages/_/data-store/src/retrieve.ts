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

import type { URLLike } from "@grafctory/core";
import type { Task } from "@grafctory/flow";
import { map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { createRetriever, type Page } from "./index.js";


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a page retrieval task.
 *
 * Hands out the page for each URL it is fed, through the retriever bound to the current execution.
 *
 * @param options Retrieval options
 * @param options.age The oldest check, in milliseconds, accepted as current; any kept copy is accepted if omitted
 *
 * @returns A task mapping each URL to the page as last checked
 */
export function retrieve(options?: {

	readonly age?: number

}): Task<URLLike, Page> {

	const retriever = service(createRetriever);

	return map(url => retriever(url, options));

}
