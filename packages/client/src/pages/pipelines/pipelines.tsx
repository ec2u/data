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

import { Pipelines } from "@ec2u/data-shared/pipelines/index.js";
import { Button } from "@grafctory/clay-widgets/button";
import { Card } from "@grafctory/clay-widgets/card";
import { Empty } from "@grafctory/clay-widgets/empty";
import { Icon } from "@grafctory/clay-widgets/icon";
import { Link } from "@grafctory/clay-widgets/link";
import { More } from "@grafctory/clay-widgets/more";
import { Stack } from "@grafctory/clay-widgets/stack";
import { Tag } from "@grafctory/clay-widgets/tag";
import { useRoute, useRouter } from "@grafctory/clay/router";
import { Clear } from "@grafctory/tile-widgets/clear";
import { Facets } from "@grafctory/tile-widgets/facets";
import { Search } from "@grafctory/tile-widgets/search";
import { Tally } from "@grafctory/tile-widgets/tally";
import { useCollection } from "@grafctory/tile/collection";
import { useMembers } from "@grafctory/tile/members";
import { useQuery } from "@grafctory/tile/query";
import { useSearch } from "@grafctory/tile/search";
import { useTally } from "@grafctory/tile/tally";
import { useEffect } from "preact/hooks";
import { ec2u, TallyOptions } from "../../index.core.js";
import { DatasetLinks } from "../../widgets/datasets/dataset.js";
import { color } from "../../widgets/datasets/links.js";
import { Size } from "../../widgets/datasets/size.js";
import { Failure } from "../../widgets/failure.js";
import { Feedback } from "../../widgets/feedback.js";
import { Page } from "../../widgets/page.js";
import { pipelines } from "./index.js";


export function PipelinesPage() {

	const route = useRoute();
	const router = useRouter();

	const [query, setQuery] = useQuery();

	const collection = useCollection({

		entry: route,
		shape: Pipelines,
		field: "resources",

		query,

		onChange: setQuery

	});

	const search = useSearch(collection, "label");
	const university = useTally(collection, "university", { label: "altLabel", size: TallyOptions });
	const targets = useTally(collection, "targets", { label: "label", size: TallyOptions });

	const members = useMembers(collection, {

		model: {

			id: {},
			label: {},
			comment: {},

			university: { id: {}, altLabel: {} }

		},

		order: { label: "asc" }

	});


	useEffect(() => router({ title: pipelines.label }), []);


	return <Page

		gist={query}

		head={<Size label={pipelines.label} collection={collection}/>}
		menu={members({

			error: ({ reload }) => <Button icon={<Icon.Reload/>} title={"Reload"} onClick={reload}/>

		}, <DatasetLinks/>)}

		tray={<Stack space={"spacing075"}>

			<p style={{

				whiteSpace: "pre-line"

			}}>

				Automated processes that feed{"\n"}
				the hub datasets: where their data{"\n"}
				comes from, how they process it{"\n"}
				and whether they rely on AI models.

			</p>

			<Facets>

				<Search name={"Name"} search={search}/>

				<Tally name={"University"} tally={university}/>
				<Tally name={"Datasets"} collapsed tally={targets}>{({ label }) => ec2u(label)}</Tally>

			</Facets>

		</Stack>}

		more={<Feedback/>}

		meta={<Clear collection={collection}/>}

	>{members({

		blank: () => <Empty look={"subtle"}><pipelines.glyph/></Empty>,
		error: ({ state }) => <Failure problem={state}><Empty><pipelines.glyph/></Empty></Failure>,

		ready: ({ state, load }) => state.length === 0 ? <Empty><pipelines.glyph/></Empty> : <>

			{state.map(({ id, label, comment, university }) => <Card key={id} lines={3}

				title={<Link href={id}>{label}</Link>}
				badge={<Tag color={color(university?.id)} look={"subtle"}>{university?.altLabel ?? "EC2U"}</Tag>}
				image={comment && <Empty><pipelines.glyph/></Empty>}

			>{comment}</Card>)}

			{load && <More onLoad={load}/>}

		</>

	})}</Page>;

}
