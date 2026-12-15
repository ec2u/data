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

import { type ComponentChildren, createElement } from "preact";
import "./counts.css";


/**
 * A row of a count grid: the thing it counts for, and its count under each measure of the grid.
 */
export type CountsRow = {

	/**
	 * The key telling the row apart from the other rows of the grid.
	 */
	readonly key: string

	/**
	 * The heading of the row, naming what it counts for.
	 */
	readonly label: ComponentChildren

	/**
	 * The counts of the row, one for each measure of the grid, in column order.
	 */
	readonly values: readonly ComponentChildren[]

};


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a count grid.
 *
 * Sets counts by several measures side by side, one row for each thing counted and one column for each measure,
 * closing on their totals, in the look of the infobox sections it follows in a sidebar. Assistive technology reads
 * each count with the row and the column heading it.
 *
 * @param options The widget configuration
 *
 * @returns The count grid, or `null` if there is no row to show
 */
export function Counts({

	label,
	columns,

	rows,
	total

}: {

	/**
	 * The heading of the column naming what each row counts for, such as `University`; none if omitted.
	 */
	label?: string

	/**
	 * The headings of the measures, in column order.
	 */
	columns: readonly string[]

	/**
	 * The rows of the grid, in display order.
	 */
	rows: readonly CountsRow[]

	/**
	 * The totals of the measures, in column order, closing the grid; no total row if omitted.
	 */
	total?: readonly ComponentChildren[]

}) {

	return rows.length === 0 ? null : createElement("ec2u-counts", {}, <table>

		<thead>
			<tr>
				{label === undefined ? <td/> : <th scope={"col"}>{label}</th>}
				{columns.map(column => <th key={column} scope={"col"}>{column}</th>)}
			</tr>
		</thead>

		<tbody>{rows.map(({ key, label, values }) => <tr key={key}>
			<th scope={"row"}>{label}</th>
			{values.map((value, index) => <td key={index}>{value}</td>)}
		</tr>)}</tbody>

		{total && <tfoot>
			<tr>
				<th scope={"row"}>Total</th>
				{total.map((value, index) => <td key={index}>{value}</td>)}
			</tr>
		</tfoot>}

	</table>);

}
