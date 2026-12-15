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
import { getResource } from "@grafctory/gear/space";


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
 * English as the project conventions require.
 *
 * @param module The address of the pipeline module, as given by `import.meta.url`
 *
 * @returns A promise resolving to the account of the pipeline its notes give
 *
 * @throws {@link !Error Error} If the notes state no `summary` in their front matter
 */
export async function getNotes(module: string): Promise<Notes> {

	return parseNotes(await getResource(".md", module));

}

/**
 * Parses integration notes.
 *
 * The label and the title are the `title` stated in the front matter, the comment its `summary`, and the description
 * the body following it, trimmed of the blank lines around it. Values continued on indented lines are joined by single
 * spaces.
 *
 * @param text The integration notes, opening with a YAML front matter block of `key: value` entries, each value
 *     continued on the indented lines below it
 *
 * @returns The account of the pipeline the notes give
 *
 * @throws {@link !Error Error} If `text` opens with no front matter, or states no `title` or `summary` in it
 */
export function parseNotes(text: string): Notes {

	const [, header = "", body = ""] = text.replace(/\r\n/g, "\n").match(/^---\n(.*?)\n---\n(.*)$/s)
		?? error<RegExpMatchArray>(new Error("missing front matter in notes"));

	const title = value(header, "title");
	const summary = value(header, "summary");

	return {
		label: title,
		title: { en: title },
		comment: { en: summary },
		description: { en: body.trim() }
	};

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Reads a value from a front matter block, its continuation lines joined by single spaces.
 */
function value(header: string, key: string): string {

	const text = header.match(new RegExp(`^${key}:(.*(?:\\n[ \\t].*)*)`, "m"))?.[1]
		?? error<string>(new Error(`missing ${key} in notes`));

	return text.split(/\s+/).filter(Boolean).join(" ");

}
