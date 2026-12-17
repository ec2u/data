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

import type { Pipeline } from "@ec2u/data-shared/pipelines/index.js";
import { error } from "@grafctory/core";
import { immutable } from "@grafctory/core/values";
import { getResource } from "@grafctory/gear/space";
import { body, frontmatter } from "@kxta/core/strings.js";


/**
 * The account of a pipeline its integration notes give: its name as label and title, the summary the catalogue of
 * pipelines shows as its comment, and the full notes its own page shows as its description.
 */
export type Notes = Required<Pick<Pipeline, "label" | "title" | "comment" | "description">>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Reads the integration notes kept beside a pipeline module.
 *
 * The notes are the Markdown file named as the module, kept in the build beside its compiled code, and written in
 * English as the project conventions require. The label and the title are the `title` stated in their front matter,
 * the comment its `summary`, and the description the body following it.
 *
 * @param module The address of the pipeline module, as given by `import.meta.url`
 *
 * @returns A promise resolving to the account of the pipeline its notes give
 *
 * @throws {@link !Error Error} If the notes state no `title` or `summary` in their front matter, or open with none
 */
export async function getNotes(module: string): Promise<Notes> {

	const text = await getResource(".md", module);
	const meta = frontmatter(text);

	const title = meta.title ?? error<string>(new Error("missing title in notes"));
	const summary = meta.summary ?? error<string>(new Error("missing summary in notes"));

	return immutable({
		label: title,
		title: { en: title },
		comment: { en: summary },
		description: { en: body(text) }
	});

}
