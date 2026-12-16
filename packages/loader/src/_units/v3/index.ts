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
import { Router } from "express";
import { AureHAL } from "./pipes/poitiers/aurehal.js";
import { RNSR } from "./pipes/poitiers/rnsr.js";


/**
 * The scanners stating claims from their sources, run first.
 */
const Scanners = [
	RNSR,
	AureHAL
];


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates the router serving the scheduled processing of research units.
 *
 * @returns A router running the whole dataset on each call to its root
 */
export function units(): Router {

	return Router().post("/", worker(() => {

		throw new Error(";( to be implemented"); // !!!

	}));

}
