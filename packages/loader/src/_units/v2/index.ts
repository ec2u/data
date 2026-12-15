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

import { type Feed, pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { count } from "@grafctory/flow/sinks";
import { flat, map } from "@grafctory/flow/tasks";
import { worker } from "@grafctory/gate/worker";
import type { Reference } from "@grafctory/qest/state";
import { Router } from "express";
import { Scraper } from "./curators/scraper.js";
import { Translator } from "./curators/translator.js";
import { AureHAL } from "./pipes/poitiers/aurehal.js";
import { RNSR } from "./pipes/poitiers/rnsr.js";


/**
 * The scanners stating claims from their sources, run first.
 */
const Scanners = [
	RNSR,
	AureHAL
];

/**
 * The curation steps refining the claims, run once the scanners are done.
 */
const Curators = [
	Scraper,
	Translator
];

/**
 * The steps bringing items in line with the claims stated about them, run once the curators are done.
 */
const Groupers = [
	match,
	prune,
	group
];


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates the router serving the scheduled processing of research units.
 *
 * @returns A router running the whole dataset on each call to its root
 */
export function units(): Router {

	return Router().post("/", worker(() => pipe(
		(items([
			...Scanners,
			...Curators,
			...Groupers,
			merge
		]))
		(flat(map(source => source())))
		(count())
	)));

}


//// Grouping //////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Matches existing items to the claims not yet backing any item and updates them, yielding their identifiers.
 */
function match(): Feed<Reference> {

	return items([]); // !!! stub

}

/**
 * Removes retracted claims from the items they backed, yielding the identifiers of the items updated.
 */
function prune(): Feed<Reference> {

	return items([]); // !!! stub

}

/**
 * Groups the claims not yet backing any item into new items, yielding the identifiers of the items created.
 */
function group(): Feed<Reference> {

	return items([]); // !!! stub

}


//// Merging ///////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Merges the claims of the items requiring attention into units and upserts them, yielding their identifiers.
 */
function merge(): Feed<Reference> {

	return items([]); // !!! stub

}
