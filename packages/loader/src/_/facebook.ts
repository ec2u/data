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

import { type AnyNode, cloneNode, type Element } from "domhandler";
import { findAll } from "domutils";
import { base } from "./base.js";


/**
 * Image addresses of hosts that sign each address anew, stating the signature and its expiry as query parameters.
 */
const Signed = /^https:\/\/[^/]+\.fbcdn\.net\//;


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Drops the signatures the Facebook content network states anew on image addresses.
 *
 * Meant as a `denoise()` rule for pages whose digest decides whether they are extracted again: the profile pictures
 * sites embed from the network carry a signature and its expiry, drawn anew for each page view, which would otherwise
 * make an unchanged page look changed on every run. Their whole query is dropped, as it states nothing else. Addresses
 * stated relative to the page are returned resolved against it, and images of other hosts are kept as stated.
 *
 * @param tree The parsed page
 *
 * @returns A copy of `tree` stating its signed image addresses without their query, leaving `tree` as it stands
 */
export function unsign(tree: AnyNode): AnyNode {

	const copy = cloneNode(tree, true); // edited in place, as domhandler offers no persistent construction API

	findAll(isSigned, [copy]).forEach(image => {
		image.attribs = { ...image.attribs, src: unsigned(resolved(image) ?? "") };
	});

	return copy;


	function isSigned(element: Element): boolean {

		const src = resolved(element);

		return element.name === "img" && src !== undefined && Signed.test(src) && URL.parse(src)?.search !== "";

	}

	function resolved(element: Element): undefined | string {
		return URL.parse(element.attribs["src"] ?? "", base(element))?.href;
	}

	function unsigned(src: string): string {

		const url = new URL(src);

		url.search = "";

		return url.href;

	}

}
