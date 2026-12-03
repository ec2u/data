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

import { type AnyNode, cloneNode, type Element, isTag } from "domhandler";
import { findAll, removeElement } from "domutils";


/**
 * Image addresses of sites that state a version drawn anew for each page view as their `v` query parameter.
 */
const CacheBusted = /^https:\/\/www\.umu\.se\//;

/**
 * Image addresses of hosts that sign each address anew, stating the signature and its expiry as query parameters.
 */
const Signed = /^https:\/\/[^/]+\.fbcdn\.net\//;

/**
 * The site whose pages embed news feeds and state the departments of a group under either of two addresses.
 */
const Site = "https://www.umu.se/";

/**
 * Addresses of the English pages of the site.
 */
const English = /^https:\/\/www\.umu\.se\/en\//;

/**
 * Addresses of the news items of the site as linked from its English pages.
 */
const EnglishNews = /^https:\/\/www\.umu\.se\/en\/news\//;

/**
 * Addresses of the news items of the site, in either language.
 */
const News = /^https:\/\/www\.umu\.se\/(en\/)?(nyheter|news)\//;


/**
 * Drops the cache busters known sites rotate on image addresses.
 *
 * Meant as a `denoise()` rule for pages whose digest decides whether they are extracted again: an image address
 * carrying a version the site draws anew for each page view would otherwise make an unchanged page look changed on
 * every run. Addresses stated relative to the page are matched against the site the page belongs to and returned
 * resolved against it. Images of other sites, and query parameters other than the version, are kept as stated.
 *
 * Images served by hosts that sign each address anew, as the Facebook content network does for the profile pictures
 * unit sites embed, lose their whole query, which states nothing but the signature and its expiry.
 *
 * @param tree The parsed page
 *
 * @returns A copy of `tree` stating its image addresses without the rotating version, leaving `tree` as it stands
 */
export function unbust(tree: AnyNode): AnyNode {

	// domhandler offers no persistent construction API: edit a private deep copy, as denoise() rules must
	// leave their input tree as it stands for the caller still holding it and for the rules applied after

	const copy = cloneNode(tree, true);

	findAll(isBusted, [copy]).forEach(image => {
		image.attribs = { ...image.attribs, src: unversioned(resolved(image) ?? "") };
	});

	return copy;


	function isBusted(element: Element): boolean {

		const src = resolved(element);

		return element.name === "img" && src !== undefined && (
			CacheBusted.test(src) && URL.parse(src)?.searchParams.has("v") === true
			|| Signed.test(src) && URL.parse(src)?.search !== ""
		);

	}

	function resolved(element: Element): undefined | string {
		return URL.parse(element.attribs["src"] ?? "", base(element))?.href;
	}

	function unversioned(src: string): string {

		const url = new URL(src);

		if ( Signed.test(src) ) { url.search = ""; } else { url.searchParams.delete("v"); }

		return url.href;

	}

}

/**
 * Drops from the pages of known sites the feeds they embed and the link variants they serve at random.
 *
 * Meant as a `denoise()` rule for pages whose digest decides whether they are extracted again. Unit pages of Umeå
 * embed the latest news of their department, as teasers and as lists, which change with every item published and say
 * nothing of the unit; and their Swedish pages link news items, and the departments a research group belongs to,
 * under either the Swedish or the English address of each, whichever the site picks for the request. Both would make
 * an unchanged page look changed. Pages of other sites are returned as they stand.
 *
 * @param tree The parsed page
 *
 * @returns A copy of `tree` without news teasers and news lists, linking news items and the departments of a group
 * under their Swedish addresses, leaving `tree` as it stands
 */
export function unfeed(tree: AnyNode): AnyNode {

	const copy = cloneNode(tree, true); // edited in place, as unbust() does

	findAll(element => isFeed(element) && isHosted(element), [copy]).forEach(feed => removeElement(feed));

	findAll(element => isSwedish(element) && settled(element) !== undefined, [copy]).forEach(link => {
		link.attribs = { ...link.attribs, href: settled(link) ?? "" };
	});

	return copy;


	function isHosted(element: Element): boolean {
		return (base(element) ?? "").startsWith(Site);
	}

	function isSwedish(element: Element): boolean {
		return isHosted(element) && !English.test(base(element) ?? "");
	}

	function isFeed(element: Element): boolean {
		return (classed(element, "generelltlistblock") || classed(element, "standardsidapuff"))
			&& findAll(isNews, element.children).length > 0;
	}

	function isNews(element: Element): boolean {
		return element.name === "a" && News.test(URL.parse(element.attribs["href"] ?? "", base(element))?.href ?? "");
	}

	/**
	 * States the Swedish address of a link the site serves under either language, if it is one.
	 */
	function settled(element: Element): undefined | string {

		const href = URL.parse(element.attribs["href"] ?? "", base(element))?.href ?? ""; // often relative to the page

		return element.name !== "a" || !English.test(href) ? undefined
			: EnglishNews.test(href) ? href.replace(EnglishNews, `${Site}nyheter/`)
				: within(element.parent, "programmeOverview") ? href.replace(English, Site)
					: undefined;

	}

	function within(node: null | AnyNode, name: string): boolean {
		return node !== null && (isTag(node) && classed(node, name) || within(node.parent, name));
	}

	function classed(element: Element, name: string): boolean {
		return (element.attribs["class"] ?? "").split(/\s+/).includes(name);
	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Finds the address a page states its relative addresses against.
 */
function base(node: null | AnyNode): undefined | string {
	return node === null ? undefined
		: isTag(node) && node.attribs["xml:base"] !== undefined ? node.attribs["xml:base"]
			: base(node.parent);
}
