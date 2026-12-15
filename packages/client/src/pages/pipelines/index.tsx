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

import { Icon } from "@grafctory/clay-widgets/icon";
import { Routes } from "@grafctory/clay/router";
import { immutable } from "@grafctory/core/values";
import { DatasetPage } from "../../widgets/datasets/dataset.js";
import { api } from "../api/index.js";
import { PipelinePage } from "./pipeline.js";
import { PipelinesPage } from "./pipelines.js";


export const pipelines = immutable({

	route: "/pipelines/",
	label: "Pipelines",
	glyph: Icon.Workflow

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export function Pipelines() {

	return <Routes>{{

		"/;meta": <DatasetPage about={pipelines} models={api.route}/>,

		"/": <PipelinesPage/>,
		"/:pipeline": <PipelinePage/>

	}}</Routes>;

}
