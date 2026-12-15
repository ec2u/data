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

import * as ec2u from "@ec2u/data-shared";
import { Datasets } from "@ec2u/data-shared";
import { server } from "@grafctory/gate";
import { client } from "@grafctory/gate/client";
import { driver } from "@grafctory/gate/driver";
import { service } from "@grafctory/gear";
import { gcp } from "@grafctory/gear-gcp";
import { createStore } from "@grafctory/data-store";
import { second } from "@kxta/core/temporal.js";
import cors from "cors";
import { resolve } from "node:path";
import { courses } from "./courses/index.js";
import { documents } from "./documents/index.js";
import { events } from "./events/index.js";
import { execute } from "./index.core.js";
import { pipelines } from "./pipelines/index.js";
import { programs } from "./programs/index.js";
import { resources } from "./resources/index.js";
import { taxonomies } from "./taxonomies/index.js";
import { units } from "./units/index.js";
import { universities } from "./universities/index.js";


await execute(() => server(service(createStore), {

		stats: true,
		depth: 3,
		limit: 100,

		locale: ["en"]

	})

		.use(cors())
		.use(client(resolve(import.meta.dirname, "static")))

		.use("/", driver(Datasets).lookup())

		.use("/universities/", universities())
		.use("/units/", units())
		.use("/programs/", programs())
		.use("/courses/", courses())
		.use("/documents/", documents())
		.use("/events/", events())
		.use("/pipelines/", pipelines())

		.use("/resources/", resources())
		.use("/taxonomies/", taxonomies())

		.listen({

			base: ec2u.base,
			port: gcp.port,

			proxies: gcp.cloud ? 1 : 0, // trust the Cloud Run front end
			grace: 8*second // below the 10s Cloud Run grace period before SIGKILL

		})
);
