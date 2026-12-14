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

import { worker } from "@grafctory/gate/worker";
import type { RequestHandler } from "express";
import { unlimited } from "./allowance.js";


/**
 * The query parameter an operator states on a call to lift the extraction allowances of the run it triggers.
 */
const Parameter = "allowance";

/**
 * The value of {@link Parameter} lifting the allowances.
 */
const Lifted = "lifted";


/**
 * Creates the handler of an endpoint running a pipe.
 *
 * The pipe runs once per call, under its extraction allowances as {@link schedule} applies them, and the call is
 * answered once the run is over, so a run that fails is reported to whoever triggered it.
 *
 * @param pipe The pipe the endpoint runs
 *
 * @returns A handler running `pipe` for each call it serves
 */
export function job(pipe: () => Promise<unknown>): RequestHandler {
	return worker(request => schedule(request.query, pipe));
}

/**
 * Runs a pipe as a call asks for it.
 *
 * A call stating `allowance=lifted` among its query parameters runs the pipe with its extraction allowances lifted,
 * for that run alone: an operator states it by hand after establishing that a source really changed as a whole, and
 * the scheduler never does. Any other call, whatever else it states, runs the pipe under its allowances.
 *
 * @param query The query parameters of the call
 * @param pipe The pipe to run
 *
 * @returns The outcome of `pipe`
 */
export function schedule(query: Readonly<Record<string, unknown>>, pipe: () => Promise<unknown>): Promise<unknown> {
	return query[Parameter] === Lifted ? unlimited(pipe) : pipe();
}
