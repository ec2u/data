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
import { integer } from "@grafctory/blue/number";
import { id, optional, required, resource } from "@grafctory/blue/resource";
import { iri, markdown, string, text, timestamp } from "@grafctory/blue/string";
import { createNamespace, resolve } from "@grafctory/core/resource";
import { content, outcome, timeline } from "./pages.core.js";


/**
 * The terms pages are stated with, private to the units pipeline as nothing a page states is published.
 */
export const terms = createNamespace(resolve(base, "terms#"), [

	"Page",

	"url",
	"status",
	"error",
	"source",
	"content",
	"digest",
	"location",
	"checked",
	"fetched",
	"changed"

]);


/**
 * An HTML page read by any agent of the units pipeline.
 *
 * A page is known by its URL alone and belongs to no agent and no seed, so every agent reading it shares one fetch
 * and one copy. It keeps what it takes to tell an edit from an unchanged page, and to read it again without checking
 * it. Whether a page is due for a check is decided by the agent asking for it, from the facts the page records.
 */
export function Page() {
	return resource({

		space: terms,
		class: terms.Page,

		name: "Page",
		description: "Web page retrieved from a remote source.",

		validators: [
			timeline,
			outcome,
			content
		]

	}, {

		id: id(),


		url: required(iri, {

			name: "URL",
			description: "Web address the page is requested at."

		}),

		location: optional(iri, {

			name: "Location",
			description: "Web address the page was last served from, after redirects."

		}),


		checked: optional(timestamp(), {

			name: "Last Checked",
			description: "UTC timestamp of the latest request for the page."

		}),

		fetched: optional(timestamp(), {

			name: "Last Fetched",
			description: "UTC timestamp of the latest successful request for the page."

		}),

		changed: optional(timestamp(), {

			name: "Last Changed",
			description: "UTC timestamp of the latest request finding the page content changed."

		}),


		status: required(integer({

			minInclusive: 0,
			maxInclusive: 599

		}), {

			name: "HTTP Status",
			description: "HTTP status code of the latest request."

		}),

		error: optional(text, {

			name: "Network Error",
			description: "Cause of the latest request failing with no response from the server."

		}),


		source: optional(string, {

			name: "Source",
			description: "Compressed HTML source of the page, as last served."

		}),

		content: optional(markdown, {

			name: "Content",
			description: "Main content of the page, with request noise removed."

		}),

		digest: optional(string, {

			name: "Digest",
			description: "Digest of the page content."

		})

	});
}
