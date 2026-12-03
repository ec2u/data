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

import { opt, type Optional } from "@grafctory/core";
import { immutable } from "@grafctory/core/values";
import { delta, type Delta } from "@grafctory/data-store";
import { fetch } from "@grafctory/data-url";
import { type Feed, pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { find } from "@grafctory/flow/sinks";
import { map, trim, when } from "@grafctory/flow/tasks";
import { digest } from "@grafctory/mime-json";
import { log } from "@grafctory/tape";
import { failure } from "./failure.js";
import { filed, Page } from "./index.js";
import { recall } from "./track.js";


const logger = log(import.meta.url);


/**
 * What a source answers when asked whether it has a page.
 */
type Answer = "present" | "absent";

/**
 * The keeper of the answers a source gave when asked whether it has a page, over a run.
 */
export type Prober = {

	/**
	 * Asks the source whether it has a page.
	 *
	 * A source that fails to answer says nothing about the page: the answer it gave on an earlier run stands, so a
	 * failed request is never read as an absence, nor as a change.
	 *
	 * @param url The address answering only for a page the source has
	 *
	 * @returns A promise resolving to `true` if the source has the page and to `false` if it answered that it has
	 * not, going by its last answer if it fails to give one now; `undefined` if it never answered at all
	 */
	resolves(url: string): Promise<Optional<boolean>>

	/**
	 * States what the run learnt.
	 *
	 * Answers to addresses the run did not ask about are never retracted, as a run cut short asks about fewer pages.
	 *
	 * @returns A feed of the deltas recording the answers that differ from the ones kept
	 */
	deltas(): Feed<Delta>

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates the keeper of the answers a source gives when asked whether it has a page.
 *
 * Each answer is kept in a private record of the loader, filed under the pipe asking and dated to the day the source
 * last gave a different one. An answer is replaced only by a different one: a request the source fails to serve leaves
 * it as it stands, and is logged. An address is asked about once a run, however many times the run names it.
 *
 * @param pipeline The name of the pipe asking, which the answers are filed under
 * @param options The options governing how answers are kept
 *
 * @returns The prober of the pages `pipeline` asks about
 *
 * @throws {@link !Error Error} If no execution is running, as the answers kept are looked up at once
 */
export function prober(pipeline: string, {

	today = new Date().toISOString().slice(0, 10)

}: {

	/**
	 * The day of the run, as an ISO date; defaults to the current day.
	 */
	readonly today?: string

} = {}): Prober {

	const source = filed(`${pipeline}/probes`);

	const { records } = recall({ source, force: false, known: new Set<string>() });

	// filled as questions are asked: an address is asked once a run, so everything naming it gets the same answer

	const asked = new Map<string, Promise<Readonly<{ answer: Optional<string>, delta?: Delta }>>>();


	return {

		async resolves(url) {

			const id = `${source}/${digest(url)}`;

			const probed = asked.get(id) ?? probe(id, url);

			asked.set(id, probed);

			const { answer } = await probed;

			return opt(answer, answer => answer === "present");

		},

		deltas() {
			return pipe(
				(items([...asked.values()]))
				(map(async probed => (await probed).delta))
				(trim())
			);
		}

	};


	async function probe(id: string, url: string): Promise<Readonly<{ answer: Optional<string>, delta?: Delta }>> {

		const kept = (await records).get(id)?.digest;
		const answer = await ask(url);

		if ( answer === undefined ) {

			logger.warning`probe <${url}> of <${pipeline}> got no answer: keeping <${kept ?? "none"}>`;

			return { answer: kept };

		} else if ( answer === kept ) {

			return { answer };

		} else {

			return { answer, delta: delta(id, Page, immutable({ id, source, digest: answer, fetched: today, changes: 0 })) };

		}

	}

}


/**
 * Asks a source whether it has a page; `undefined` if it fails to say.
 */
async function ask(url: string): Promise<Optional<Answer>> {
	return pipe(
		(items([new Request(url, { method: "HEAD" })]))
		(fetch())
		(when<Response, Optional<Answer>>(response => response.ok,
			map((): Answer => "present"),
			responses => pipe(
				(items(responses))
				(failure())
				(map(({ outcome }) => outcome === "missing" ? "absent" : undefined))
			)
		))
		(find())
	);
}
