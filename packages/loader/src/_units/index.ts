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

/**
 * Scheduled processing of research units.
 *
 * One handler runs the whole units dataset in place of an endpoint and a schedule slot for each pipeline. A run works
 * through two stages, so that no two pipelines ever touch the units of a university at the same time and downstream
 * work is spent only on the units that moved.
 *
 * - **Discovery**: the discovery pipelines run one after the other, each on its own schedule of due seeds, so pins
 *   never race and no staggered schedule is needed to keep runs apart
 * - **Attention**: each pipeline hands on the units whose leads it stated, changed or withdrew, and the handler
 *   gathers them as the set of units needing attention
 * - **Downstream**: curation, composition and reaping run on that set alone, with no scan of the store to find what
 *   changed and no bookkeeping of their own on leads
 *
 * The handler stays sound under failure and interruption:
 *
 * - **Isolated pipelines**: a pipeline that fails is logged and skipped, and the others run as planned; the units it
 *   flagged before failing still reach downstream, as each lead it committed stands on its own
 * - **Durable attention**: each flagged unit is marked in the store as it is flagged and cleared once downstream has
 *   settled it, so a run cut short leaves its marks to the next one rather than losing them with its memory
 * - **Idempotent stages**: discovery skips unchanged leads and downstream recomputes a unit from its leads, so a stage
 *   repeated after an interruption wastes effort and corrupts nothing
 *
 * @module
 */

import { type Feed, pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { map } from "@grafctory/flow/tasks";
import type { Reference } from "@grafctory/qest/state";
import { log, report } from "@grafctory/tape";
import { Router } from "express";
import { job } from "../_1/sync/jobs.js";
import { RNSR } from "./pipes/poitiers/rnrs.js";


/**
 * The discovery pipelines, keyed by the code naming them in the logs, in the order they run.
 */
const Pipelines: Readonly<Record<string, () => Feed<Reference>>> = {

	"units-poitiers-rnsr": RNSR

};


const logger = log(import.meta.url);


/**
 * Creates the router serving the scheduled processing of research units.
 *
 * @returns A router running the whole dataset for each call to its root
 */
export function units(): Router {

	return Router().post("/", job(process));

}

/**
 * Runs the discovery pipelines, then settles the units needing attention.
 *
 * @returns A promise settling once every unit flagged by this run or left marked by an earlier one is settled
 */
export async function process(): Promise<void> {

	const flagged = await discover();
	const pending = await marked();

	await settle(new Set([...pending, ...flagged]));

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Runs the discovery pipelines one after the other.
 *
 * @returns A promise resolving to the units the pipelines flagged for attention
 */
async function discover(): Promise<ReadonlySet<Reference>> {

	const flagged = await Object.entries(Pipelines).reduce(
		async (done, [code, pipeline]) => [...await done, ...await drain(code, pipeline)],
		Promise.resolve<readonly Reference[]>([])
	);

	return new Set(flagged);

}

/**
 * Runs a discovery pipeline, marking each unit it flags as it goes.
 *
 * A pipeline that fails is logged and yields nothing here: the units it flagged before failing are already marked,
 * and reach downstream through {@link marked}.
 */
async function drain(code: string, pipeline: () => Feed<Reference>): Promise<readonly Reference[]> {

	try {

		return await pipe(
			(items(pipeline()))
			(map(async (unit: Reference): Promise<Reference> => {

				await mark(unit);

				return unit;

			}))
			(toArray())
		);

	} catch ( error ) {

		logger.error`failed pipeline <${code}>: ${report(error)}`;

		return [];

	}

}


/**
 * Marks a unit as needing attention.
 */
async function mark(unit: Reference): Promise<void> {

	// !!! durable attention: persist the mark, as the open points of the design notes discuss

	logger.debug`marked <${unit}>`;

}

/**
 * Lists the units left marked by earlier runs.
 */
async function marked(): Promise<readonly Reference[]> {

	// !!! durable attention: read the marks persisted by mark()

	return [];

}

/**
 * Settles the units needing attention.
 */
async function settle(units: ReadonlySet<Reference>): Promise<void> {

	// !!! curate, compose and reap each unit, clearing its mark once settled

	logger.info`flagged <${units.size}> units for attention`;

}
