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


import { Pipeline } from "@ec2u/data-shared/pipelines/index.js";
import { Markdown } from "@grafctory/clay-markdown";
import { Button } from "@grafctory/clay-widgets/button";
import { Empty } from "@grafctory/clay-widgets/empty";
import { Heading } from "@grafctory/clay-widgets/heading";
import { Icon } from "@grafctory/clay-widgets/icon";
import { Infobox } from "@grafctory/clay-widgets/infobox";
import { Link } from "@grafctory/clay-widgets/link";
import { Path } from "@grafctory/clay-widgets/path";
import { useRoute, useRouter } from "@grafctory/clay/router";
import { opt } from "@grafctory/core";
import { by, locale } from "@grafctory/core/order";
import { useResource } from "@grafctory/tile/resource";
import { useEffect } from "preact/hooks";
import { ec2u } from "../../index.core.js";
import { DatasetLink } from "../../widgets/datasets/dataset.js";
import { Failure } from "../../widgets/failure.js";
import { Feedback } from "../../widgets/feedback.js";
import { Page } from "../../widgets/page.js";
import { pipelines } from "./index.js";


export function PipelinePage() {

	const route = useRoute();
	const router = useRouter();

	const resource = useResource({

		entry: route,
		shape: Pipeline,

		model: {

			id: {},

			label: {},
			description: {},

			university: { id: {}, altLabel: {} },
			targets: { id: {}, label: {} }

		}

	});

	const title = resource({

		blank: pipelines.label,
		error: pipelines.label,

		ready: ({ state }) => state.label

	});


	useEffect(() => router({ title }), [title]);


	return <Page

		head={<Path>

			<Link href={pipelines.route}>{pipelines.label}</Link>

		</Path>}

		menu={resource({

			error: ({ reload }) => <Button icon={<Icon.Reload/>} title={"Reload"} onClick={reload}/>

		}, <DatasetLink href={pipelines.route}/>)}

		tray={resource({

			ready: ({ state: { university, targets } }) => <Infobox>{[

				{
					University: opt(university, value => <Link href={value.id}>{value.altLabel}</Link>),
					Datasets: <ul>{[...targets] // copy, as targets are shared
						.sort(by(({ label }) => label, locale()))
						.map(({ id, label }) => <li key={id}>
							<Link href={id} query={opt(university, ({ id }) => ({ university: id }))}>{ec2u(label)}</Link>
						</li>)
					}</ul>
				}

			]}</Infobox>

		})}

		more={<Feedback/>}

	>{resource({

		blank: () => <Empty look={"subtle"}><pipelines.glyph/></Empty>,
		error: ({ state }) => <Failure problem={state}><Empty><pipelines.glyph/></Empty></Failure>,

		ready: ({ state: { label, description } }) => <>

			<Heading>{label}</Heading>

			{opt(description, text => <Markdown>{text}</Markdown>)}

		</>

	})}</Page>;

}
