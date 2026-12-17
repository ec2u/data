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

import { CommentLength, LabelLength } from "@ec2u/data-shared";
import type { Partner } from "@ec2u/data-shared/index.core.js";
import { getPersonId, Person, persons } from "@ec2u/data-shared/persons/index.js";
import { getUnitId, Unit, units, Units } from "@ec2u/data-shared/units/index.js";
import type { State } from "@grafctory/blue/value";
import { opt } from "@grafctory/core";
import { localised } from "@grafctory/core/language";
import { clip, tidy } from "@grafctory/core/strings";
import { immutable } from "@grafctory/core/values";
import { delta, type Delta, lookup, retire, settle, type Tally } from "@grafctory/data-store";
import { type Feed, pipe, type Sink, type Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray, toSet } from "@grafctory/flow/sinks";
import { distinct, flat, fork, map, tee, trim } from "@grafctory/flow/tasks";
import { digest } from "@grafctory/mime-json";
import { validate } from "@grafctory/mime-jsonld";
import type { Reference } from "@grafctory/qest/state";
import { attend, roster } from "../../_/sync/entries.js";
import { allowance } from "../../_/sync/index.js";
import { delist } from "../../_/sync/records.js";
import { type Classified, classify } from "../tasks/classify.js";
import { translate } from "../tasks/translate.js";


const Analysis = 10; // the number of drafts translated and classified at the same time by the model // !!! as option

const Survival = 0.75; // the smallest fraction of the stored units a sheet must account for // !!! as option


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A unit as read from a source, independent of the university listing it.
 *
 * The identifier is the key the source lists the unit under, and so are the identifiers of its parent units; the heads
 * are stated as the source names them. The sink resolves them and derives the label, the comment, the dataset and
 * university links, the fingerprint and the classification, so a draft carries only what the source itself states.
 */
export type Draft = {

	readonly id: string

	readonly identifier?: string
	readonly isDefinedBy?: string

	readonly prefLabel: Dictionary
	readonly altLabel?: string
	readonly definition?: Dictionary

	readonly homepage: readonly string[]
	readonly mbox: readonly string[]

	/**
	 * The keys of the units the unit belongs to within the same listing; empty for a unit standing directly under its
	 * university, which the sink then states as its only parent besides the virtual institutes it takes part in.
	 */
	readonly unitOf: readonly string[]

	/**
	 * The identifiers of the virtual institutes the unit takes part in.
	 */
	readonly institutes: readonly Reference[]

	readonly heads: readonly Name[]

	/**
	 * The kind of unit in the words of its own university, as the source gives it. It is stated with the unit and also
	 * guides the classification, which assigns the EC2U unit type kept apart from it.
	 */
	readonly type?: Dictionary

	/**
	 * The research topics the source states in its own words, as cues for the classification.
	 */
	readonly cues?: {
		readonly topics?: string
	}

}

/**
 * A text stated in one or more languages, keyed by language tag.
 */
export type Dictionary = { readonly [tag: string]: string };

/**
 * A person as named by a source.
 */
export type Name = {

	readonly title?: string
	readonly givenName: string
	readonly familyName: string

}

/**
 * A draft left to complete, along with the fingerprint it is recorded with once stated.
 */
export type Entry = {

	readonly hash: string
	readonly draft: Draft

}

/**
 * A classified entry along with the valid states of the people it names as heads.
 */
export type Staffed = Classified & {

	readonly people: readonly State<typeof Person>[]

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a sink keeping the units listed by a university in line with the listing, one unit at a time.
 *
 * Every unit is stated as it is drawn, each in a store operation of its own, so a run cut short keeps what it has
 * stated and the next one carries on from there. Each draft is judged against a record of its own, kept apart from the
 * unit as {@link roster} describes, and a draft reading as its record states is not completed again: an unchanged
 * sheet costs a comparison per row. The first run keeping records takes over the digests stored with the units, so it
 * completes none of the rows an earlier run had already stated, as long as they still read the same.
 *
 * The remaining drafts are admitted to completion through the day's {@link allowance} of the source, then translated,
 * classified and stated along with their heads, as {@link complete} describes. Drafts past the allowance are left as
 * they stand for a later day: the run states everything else and then fails, so it is reported like any other failed
 * run. Every attempt is recorded, whatever its outcome, and a draft dropped on the way is named in the log. It then
 * waits before it is tried again, so a draft the model keeps failing on does not cost a model call on every run.
 *
 * Under `force` the records are ignored, so the source counts as not held yet: every draft is completed and stated
 * afresh, without limit and with no account kept of what is extracted, while every attempt is still recorded.
 *
 * The units the store holds for the university and the feed never named are retracted along with their records once the
 * feed has been drawn whole, so nothing is retired on the strength of a partial reading. A feed listing fewer than
 * three quarters of the stored units retracts nothing and logs a warning, and the rest of the run goes through all the
 * same: a truncated or unreachable sheet costs neither the units nor the run.
 *
 * @param university The university the units are attributed to
 *
 * @param options The options governing how drafts are stated
 * @param options.force Whether every draft is stated afresh, ignoring its record and the extraction allowance of the
 * source; defaults to `false`
 * @param options.pipeline The name of the pipe running the sink, labelling its model calls to charge their cost to it
 *
 * @returns A sink drawing a feed of unit drafts and resolving to a tally of what it did
 *
 * @throws {@link !RangeError RangeError} If the store rejects a unit as invalid, with the units already stated kept
 *
 * @throws {@link !RangeError RangeError} After stating everything else, if the extraction allowance of the source
 * refused any draft, leaving it for a later day
 */
export function sync(university: Partner, {

	force = false,
	pipeline

}: {

	readonly force?: boolean
	readonly pipeline: string

}): Sink<Draft, Tally> {

	return async drafts => {

		const entries = roster({
			pipeline,
			force,
			known: force ? new Set<string>() : stated(university) // units completed before records were kept
		});

		const quota = allowance({ source: pipeline, stored: entries.held });

		const tally = await pipe(
			(items(drafts))
			(tee(
				drafts => pipe(
					(items(drafts))
					(map((draft): Entry => ({ hash: digest(draft), draft })))
					(attend(entries, quota, {
						concurrency: Analysis,
						name: ({ id }) => id,
						id: ({ id }) => getUnitId(university.id, id),
						complete: complete(university, pipeline)
					}))
				),
				drafts => pipe(
					(items(drafts))
					(map(({ id }) => id))
					(retract(university))
				),
				drafts => pipe(
					(items(drafts))
					(map(({ id }) => entries.filing(id)))
					(delist(entries.source))
				)
			))
			(settle())
		);

		entries.close();
		quota.close(); // what the run was admitted to state is committed: a refused entry now fails it

		return tally;

	};

}


/**
 * Retrieves the digests recorded with the units the store holds for a university.
 *
 * @param university The university whose units are looked up
 *
 * @returns A promise resolving to the digests recorded with the stored units of `university`
 */
export function stated(university: Partner): Promise<ReadonlySet<string>> {
	return pipe(
		(lookup({

			entry: units.id,
			shape: Units,

			model: { resources: { fingerprint: {}, "?university": [university.id] } } // !!! DSL

		}))
		(map(unit => unit.fingerprint))
		(trim())
		(toSet())
	);
}

/**
 * Creates a unit completer.
 *
 * Completes each entry into the deltas stating its unit and heads, recording the entry fingerprint with the unit.
 * Completing a draft translates its name and description to English where the source states them only in the local
 * language, and tags the unit with its type from the EC2U organisation taxonomy and with up to three research subjects
 * from EuroSciVoc. A draft the model fails on is dropped, leaving the unit the store holds for it, if any, exactly as
 * the last successful run stated it. {@link sync} records the failure, so the draft is not completed again at once.
 *
 * The heads a unit names are stated alongside it, so the names they are shown with are held wherever the unit is; they
 * are never retracted along with it, as other resources, such as the documents of the same university, may name the
 * same people as well. A head whose state fails validation is logged and left out, and the unit is stated without it,
 * so no unit links a person the store lacks, whatever the source states about its heads.
 *
 * @param university The university the units are attributed to
 * @param pipeline The name of the pipe running the task, labelling its model calls so their cost is charged to it
 *
 * @returns A task converting a feed of entries into a feed of deltas stating their units and heads
 */
export function complete(university: Partner, pipeline: string): Task<Entry, Delta> {

	return entries => {

		const harvested = new Date().toISOString();

		return pipe(
			(items(entries))
		(fork(Analysis, entries => pipe(
				(items(entries))
				(translate(university, pipeline))
				(classify(pipeline))
			)))
			(map(staff))
			(tee(
				define(harvested),
				heads()
			))
		);

	};


	/**
	 * Settles the people a draft names as heads, leaving out the ones that fail validation, so the unit links only
	 * people that are stated alongside it in the same run, never ones the store doesn't hold.
	 */
	async function staff(classified: Classified): Promise<Staffed> {
		return immutable({

			...classified,

			people: await pipe(
				(items(classified.draft.heads))
				(map(name => immutable({

					...name,

					id: getPersonId(university.id, name.familyName, name.givenName),

					dataset: persons.id,
					university: university.id,

					label: clip(tidy(`${name.givenName} ${name.familyName}`), LabelLength)

				})))
				(distinct(person => person.id))
				(validate(Person))
				(toArray())
			)

		});
	}

	function define(harvested: string): Task<Staffed, Delta> {

		return staffed => pipe(
			(items(staffed))
			(map(state))
			(validate(Unit))
			(map(unit => delta(unit.id, Unit, { ...unit, harvested })))
		);


		function state({

			hash,

			draft: {

				id,

				prefLabel,
				definition,

				unitOf,
				institutes,

				heads,

				cues,

				...draft

			},

			classification,
			subject,

			people

		}: Staffed) {

			return immutable({

				...draft,

				id: getUnitId(university.id, id),

				dataset: units.id,
				university: university.id,

				generated: true,

				label: Object.fromEntries(Object.entries(localised(tidy)(prefLabel)).map(([tag, label]) =>
					[tag, clip(label, LabelLength)]
				)),

				comment: opt(definition, definition => Object.fromEntries(Object.entries(definition).map(([tag, text]) =>
					[tag, clip(text, CommentLength)]
				))),

				prefLabel: localised(tidy)(prefLabel),
				definition,

				unitOf: [
					...(unitOf.length === 0 ? [university.id] : unitOf.map(key => getUnitId(university.id, key))),
					...institutes
				],

				hasHead: people.map(({ id }) => id),

				classification,
				subject,

				fingerprint: hash

			});

		}

	}

	function heads(): Task<Staffed, Delta> {
		return staffed => pipe(
			(items(staffed))
			(flat(map(({ people }) => people)))
			(distinct(person => person.id))
			(map(person => delta(person.id, Person, person)))
		);
	}

}

/**
 * Creates a unit retractor.
 *
 * Watches the keys a scan names and, once it has been drawn whole, retracts the units the store holds for the
 * university and the scan never named, so nothing is retired on the strength of a partial reading. A scan naming fewer
 * than three quarters of the stored units retracts nothing and logs a warning, while the rest of the run goes through.
 *
 * @param university The university the units are attributed to
 *
 * @returns A task converting a feed of unit keys into a feed of deltas retracting the units the feed never named
 */
export function retract(university: Partner): Task<string, Delta> {

	return keys => {

		const existing: Feed<string> = pipe(
			(lookup({

				entry: units.id,
				shape: Units,

				model: { resources: { id: {}, "?university": [university.id] } } // !!! DSL

			}))
			(map(unit => unit.id))
		);

		return pipe(
			(items(keys))
			(map(key => getUnitId(university.id, key)))
			(retire({ survival: Survival, existing }))
			(map(id => delta(id, Unit, null)))
		);

	};

}
