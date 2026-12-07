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

import { Router } from "express";
import { Coimbra } from "./pipes/coimbra.js";
import { Jena } from "./pipes/jena.js";
import { Linz } from "./pipes/linz.js";
import { LLL } from "./pipes/lll.js";
import { PaviaDoctorates } from "./pipes/pavia-doctorates.js";
import { PaviaPortal } from "./pipes/pavia-portal.js";
import { Pavia } from "./pipes/pavia.js";
import { Poitiers } from "./pipes/poitiers.js";
import { Salamanca } from "./pipes/salamanca.js";
import { Umea } from "./pipes/umea.js";
import { job } from "../_/v1/sync/index.js";


export function offerings(): Router {

	return Router()

		.post("/coimbra", job(Coimbra))
		.post("/jena", job(Jena))
		.post("/linz", job(Linz))
		.post("/lll", job(LLL))
		.post("/pavia", job(Pavia))
		.post("/pavia-doctorates", job(PaviaDoctorates))
		.post("/pavia-portal", job(PaviaPortal))
		.post("/poitiers", job(Poitiers))
		.post("/salamanca", job(Salamanca))
		.post("/umea", job(Umea));

}
