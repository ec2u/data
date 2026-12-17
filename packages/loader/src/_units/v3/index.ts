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
 * One endpoint maintains the whole units dataset. Each call runs the scanners one after the other, so that no two of
 * them ever state takes at once, then resolves the takes still without a unit, and finally translates and composes
 * the units of each university in turn.
 *
 * A step that fails is logged and the others run as planned, as every take a scanner committed stands on its own and
 * every later step reads the takes afresh; the call fails once all steps have run, so that it is reported like any
 * other failed run.
 *
 * @module
 */

import { Pipeline } from "@ec2u/data-shared/pipelines/index.js";
import { createStore } from "@grafctory/data-store";
import { type Feed, pipe } from "@grafctory/flow";
import { toArray } from "@grafctory/flow/sinks";
import { service } from "@grafctory/gear";
import type { Reference } from "@grafctory/qest/state";
import { log, report } from "@grafctory/tape";
import { Router } from "express";
import { job } from "../../_/sync/jobs.js";
import { AureHAL, AureHALPipeline } from "./pipes/poitiers/aurehal.js";
import { RNSR, RNSRPipeline } from "./pipes/poitiers/rnsr.js";
import { compose } from "./steps/compose.js";
import { resolve } from "./steps/resolve.js";
import { translate, TranslationPipeline } from "./steps/translate.js";


/**
 * The scanners stating takes from their sources, in the order they run.
 */
const Scanners: readonly (readonly [Pipeline, () => Feed<Reference>])[] = [
	[RNSRPipeline, RNSR],
	[AureHALPipeline, AureHAL]
];


const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A named step of a run.
 */
type Step = readonly [name: string, task: () => Promise<unknown>]


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates the router serving the scheduled processing of research units.
 *
 * @returns A router running the whole dataset on each call to its root
 */
export function units(): Router {
	return Router().post("/", job(Units));
}

/**
 * Runs every scanner, resolves their takes, then translates and composes the units of each university.
 *
 * @returns A promise settling once every step has run
 *
 * @throws {@link !AggregateError AggregateError} Once every step has run, if any failed, collecting their errors
 */
export async function Units(): Promise<void> {

	await record([...Scanners.map(([pipeline]) => pipeline), TranslationPipeline]);

	const universities = [...new Set(Scanners.flatMap(([{ university }]) => university === undefined ? [] : [university]))];

	const steps: readonly Step[] = [

		...Scanners.map(([pipeline, scan]): Step => [pipeline.id, () => pipe(scan())(toArray())]),

		["resolution", resolve],

		...universities.flatMap((university): readonly Step[] => [
			[`translation of <${university}>`, () => translate(university)],
			[`composition of <${university}>`, () => compose(university)]
		])

	];

	const failures = await steps.reduce(
		async (failures, step) => [...await failures, ...await attempt(step)],
		Promise.resolve<readonly unknown[]>([])
	);

	if ( failures.length > 0 ) {
		throw new AggregateError(failures, `failed <${failures.length}> of <${steps.length}> steps`);
	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Stores the records of the pipelines a run involves, so that they follow the code.
 */
async function record(pipelines: readonly Pipeline[]): Promise<void> {
	await Promise.all(pipelines.map(pipeline => service(createStore).insert({
		entry: pipeline.id,
		shape: Pipeline,
		state: pipeline
	})));
}

/**
 * Runs a step, logging its failure.
 *
 * @returns A promise resolving to the error the step failed with, if any
 */
async function attempt([name, task]: Step): Promise<readonly unknown[]> {
	try {

		await task();

		return [];

	} catch ( error ) {

		logger.error`failed ${name}: ${report(error)}`;

		return [error];

	}
}
