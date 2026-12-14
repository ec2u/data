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
 * Consistency rules of lead and scan records.
 *
 * Holds the validators of the lead and scan shapes, so that a record that contradicts itself is refused by the store
 * on insertion, rather than stored and later read back by a composition or a scheduler as a plausible record.
 *
 * @module
 */

import { isObject, isString, safe } from "@grafctory/core";
import { test, type Validator } from "@grafctory/core/trace";
import type { Resource } from "@grafctory/qest/state";


/**
 * Checks that the content of a lead serialises a fragment.
 *
 * A fragment is a partial description of a resource, so the content of a lead reads back as a JSON object: a
 * malformed text, an array or a scalar would fail every composition of the resource the lead describes. A lead with no
 * content passes, leaving its absence to the shape.
 */
export const fragment: Validator<Resource> = test(({ content }) =>
	!isString(content)
	|| isObject(safe(() => JSON.parse(content)))
	|| ["content not serialising a JSON object"]
);

/**
 * Checks that a scan states its outcome and the time it took together.
 *
 * Both are recorded once the scan ends, so a scan states either both or neither: a scan with an elapsed time and no
 * status would read as one still running or stopped before its end.
 */
export const outcome: Validator<Resource> = test(({ status, elapsed }) =>
	(status === undefined) === (elapsed === undefined)
	|| ["status disagreeing with the elapsed time"]
);
