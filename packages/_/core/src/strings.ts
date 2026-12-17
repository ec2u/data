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
 * String utilities.
 *
 * Reads Markdown documents opening with a front matter block, splitting the values it declares from the content
 * following it, as a companion to the extractions `@grafctory/core/strings` offers.
 *
 * @module
 */

import { type Markdown, tidy } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";


/**
 * Matches a front matter block fenced by `---` lines and opening markdown content after any blank lines, capturing
 * the lines between the fences.
 *
 * Line terminators are expected as `\n`, so content is matched only once its line terminators are normalised.
 */
const FrontMatterPattern = /^(?:[ \t]*\n)*---[ \t]*\n((?:.*?\n)?)---[ \t]*(?:\n|$)/su;

/**
 * Matches a key declared at the start of a front matter line, capturing the value following it together with the
 * indented lines continuing it.
 */
const DeclarationPattern = /^([\w-]+)[ \t]*:(.*(?:\n[ \t].*)*)/gmu;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Front matter values.
 *
 * Maps each key a Markdown document declares in its front matter to the value it is given, as a plain string.
 */
export interface Meta {

	readonly [key: string]: string

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Reads the values a Markdown document declares in its front matter.
 *
 * Front matter is a block between `---` fences opening the document, possibly after blank lines; an unclosed fence is
 * content and declares nothing. Within the block, each line opening with `key:` at the start of the line declares a
 * value, continued on the indented lines below it, and lines of any other form are ignored. Values are read as follows:
 *
 * - Line terminators (`\r\n`, `\r`, `\n`) are normalised to `\n`
 * - A value is the text following the first colon, with continuation lines joined and runs of whitespace folded to
 *   single spaces, then trimmed
 * - A key declared more than once takes its last value
 *
 * @param markdown The Markdown document to read
 *
 * @returns An immutable {@link Meta} of the values `markdown` declares in its front matter; empty if it opens with no
 *     front matter
 *
 * @see {@link body} for the companion extraction, returning the content following the front matter
 */
export function frontmatter(markdown: Markdown): Meta {

	const [block] = partition(markdown);

	return immutable(Object.fromEntries(Array.from(
		block.matchAll(DeclarationPattern),
		([, key = "", value = ""]) => [key, tidy(value)]
	)));

}

/**
 * Reads the content of a Markdown document, following its front matter.
 *
 * Line terminators and front matter are read as {@link frontmatter} reads them.
 *
 * @param markdown The Markdown document to read
 *
 * @returns The trimmed content following the front matter of `markdown`, with line terminators normalised; the whole
 *     trimmed document if it opens with no front matter
 *
 * @see {@link frontmatter} for the companion extraction, returning the values the front matter declares
 */
export function body(markdown: Markdown): Markdown {

	const [, content] = partition(markdown);

	return content.trim();

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Partitions a Markdown document into the lines of its front matter and the content following it, with line
 * terminators normalised.
 */
function partition(markdown: Markdown): readonly [block: string, content: Markdown] {

	const text = markdown.replace(/\r\n?/gu, "\n");
	const match = text.match(FrontMatterPattern);

	return match ? [match[1] ?? "", text.slice(match[0].length)] : ["", text];

}
