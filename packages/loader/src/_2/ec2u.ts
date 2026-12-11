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

import { base } from "@ec2u/data-shared";
import { resolve } from "@grafctory/core/resource";
import { Reference } from "@grafctory/qest/state";


/**
 * Identifies a pipeline.
 *
 * @param code The code naming the pipeline, unique among all pipelines whatever the dataset their reports describe
 *
 * @returns The identifier of the pipeline named `code`
 */
export function getPipelineId(code: string): Reference {

	return resolve(base, `/pipelines/${encodeURIComponent(code)}`);

}

/**
 * Identifies a report stated by a pipeline.
 *
 * The same key always names the same report of a pipeline, so that a source re-read on a later run finds the reports it
 * already stated, while equal keys used by different pipelines never name the same report.
 *
 * @param pipeline The identifier of the pipeline stating the report
 * @param key The key the pipeline names the described resource with
 *
 * @returns The identifier of the report stated by `pipeline` under `key`
 */
export function getReportId(pipeline: Reference, key: string): Reference {

	return `${pipeline}/${encodeURIComponent(key)}`;

}
