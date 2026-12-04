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

import { Button } from "@grafctory/clay-widgets/button";
import { Icon } from "@grafctory/clay-widgets/icon";
import { Link } from "@grafctory/clay-widgets/link";
import { opt } from "@grafctory/core";
import type { Lexicon } from "@grafctory/core/resource";
import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";
import { prefixed } from "./shapes.core.js";
import "./widgets.css";


/**
 * Sets out a code block, with a button copying its text, as shown, to the clipboard.
 */
export function Code({ children }: { children: ComponentChildren }) {

	const code = useRef<HTMLElement>(null);

	return <pre class={"tile-api-shape-code"}>

		<Button icon={<Icon.Copy/>} title={"Copy"}
			onClick={() => opt(code.current?.textContent ?? undefined, text => navigator.clipboard.writeText(text))}
		/>

		<code ref={code}>{children}</code>

	</pre>;

}

/**
 * Sets out code within the flow of text, such as a route, a prefix, a namespace, a datatype or a check, in mono face.
 */
export function Mono({ children }: { children: ComponentChildren }) {
	return <span class={"tile-api-code"}>{children}</span>;
}

/**
 * Sets out a keyword of a code block.
 */
export function Keyword({ children }: { children: string }) {
	return <span class={"tile-api-shape-keyword"}>{children}</span>;
}

/**
 * Sets out rows as a table under its column headings.
 *
 * The last row sits in a row group of its own: sticky column headings are held within their row group, so they leave
 * as soon as the top of the last row reaches them, whatever its height, and scroll away together with it.
 */
export function Listing({ routes = false, columns, rows }: {

	/**
	 * Whether the table lists API routes, with the model of their resources between them and their descriptions.
	 */
	routes?: boolean

	/**
	 * The column headings.
	 */
	columns: readonly string[]

	/**
	 * The table rows.
	 */
	rows: readonly ComponentChildren[]

}) {
	return <table class={routes ? "tile-api-index tile-api-index-routes" : "tile-api-index"}>

		<tbody>

			<tr class={"tile-api-index-head"}>{columns.map(column => <th key={column}>{column}</th>)}</tr>

			{rows.slice(0, -1)}

		</tbody>

		<tbody>{rows.slice(-1)}</tbody>

	</table>;
}

/**
 * Sets out the last entry of a group of rows in a row group of its own.
 *
 * Sticky column headings are held within their row group, so the headings of the group leave as soon as the top of
 * its last entry reaches them, whatever the height of the entry, and scroll away together with it.
 */
export function Last({ children }: { children: ComponentChildren }) {
	return <tbody role={"rowgroup"}>{children}</tbody>;
}

/**
 * Sets out the control unfolding all entries while any is folded, folding all otherwise.
 */
export function FoldAll({ folded, onToggle }: { folded: boolean, onToggle: () => void }) {
	return <Button look={"subtle"}
		icon={folded ? <Icon.UnfoldAll/> : <Icon.FoldAll/>}
		title={folded ? "Unfold All" : "Fold All"}
		onClick={onToggle}
	/>;
}

/**
 * Sets out the control unfolding or folding the rows an entry discloses, identified by `controls`.
 */
export function Fold({ open, controls, onToggle }: {
	open: boolean
	controls: readonly string[]
	onToggle: () => void
}) {
	return <Button look={"subtle"}
		controls={controls.join(" ")}
		expanded={open}
		icon={open ? <Icon.Fold/> : <Icon.Unfold/>}
		title={open ? "Fold" : "Unfold"}
		onClick={onToggle}
	/>;
}

/**
 * Sets out an IRI as its prefixed name, linked to its definition, which is the IRI itself unless stated otherwise.
 */
export function Term({ lexicon, iri, href = iri }: { lexicon: Lexicon, iri: string, href?: string }) {
	return <span class={"tile-api-shape-literal"} title={iri}><Link href={href}>{prefixed(lexicon, iri)}</Link></span>;
}

/**
 * Renders a one-line datatype text within the flow of a table cell, setting its code spans in the mono face of the
 * API docs and its Markdown links as links, and leaving any other markup as it stands.
 */
export function Inline({ text }: { text: string }) {
	return <>{text.split(/(`[^`]*`|\[[^\]]*]\([^)]*\))/).map((part, index) => {

		const link = part.match(/^\[([^\]]*)]\(([^)]*)\)$/);

		return part.length > 1 && part.startsWith("`") && part.endsWith("`")
			? <Mono key={index}>{part.slice(1, -1)}</Mono>
			: link !== null ? <Link key={index} href={link[2] ?? ""}>{link[1]}</Link>
				: part;

	})}</>;
}
