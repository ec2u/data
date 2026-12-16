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

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Optional } from "@grafctory/core";
import { createStore } from "@grafctory/data-store";
import { bind, executor } from "@grafctory/gear";
import { createGCPVault } from "@grafctory/gear-gcp/secrets";
import { getPackage, getPath } from "@grafctory/gear/space";
import { createVault } from "@grafctory/gear/vault";
import { createFetch } from "@grafctory/http";
import { basic } from "@grafctory/http/basic";
import type { Store, StoreClient } from "@grafctory/keep";
import { createSPARQLStore } from "@grafctory/keep-sparql";
import { createGoogleAI, GenerateContentResponse } from "@grafctory/llms-google";
import { createHTTPRepository } from "@grafctory/wire-sparql-http";
import { unlimited } from "./sync/allowance.js";
import { difference } from "./sync/difference.js";
import { createWitness, type Reading } from "./sync/witness.js";


const environment = process.env.DATA_ENVIRONMENT || "edge";


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

if ( import.meta.main ) {

	const [module, name, wait = "2"] = process.argv.slice(2);

	const minutes = Number.parseFloat(wait);

	if ( module === undefined || name === undefined || !Number.isFinite(minutes) || minutes < 0 ) {

		console.error("usage: probe <pipe module> <pipe export> [minutes between the two reads]");

		process.exitCode = 2;

	} else {

		const pipe: unknown = (await import(pathToFileURL(resolve(import.meta.dirname, "..", module)).href))[name];

		if ( typeof pipe !== "function" ) {

			console.error(`unknown pipe <${name}> in <${module}>`);

			process.exitCode = 2;

		} else {

			console.log(await probe(
				pipe as () => Promise<unknown>, // ;(cast) a pipe is an exported function taking no argument
				minutes,

				// named after the module as well, as pipes of different datasets export the same name

				resolve(getPackage(import.meta.dirname), "cache", "probes",
					`${module.replace(/\.[jt]s$/, "").replace(/[^\w-]+/g, "-")}-${name}.json`
				)
			));

		}

	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * What a probe keeps of the reading of a page or an entry.
 */
export type Probed = {

	/**
	 * The address or name the source lists what was read under.
	 */
	readonly name: string

	/**
	 * The key computed for what was read.
	 */
	readonly key: string

	/**
	 * The key the deployed loader recorded; absent if it recorded none.
	 */
	readonly recorded?: string

	/**
	 * The document content is extracted from; absent for an entry of a source record.
	 */
	readonly document?: string

	/**
	 * The key and the document of the page the deployed loader last kept, read by the code on the workstation;
	 * absent if no page was kept, it could not be read or it was not asked for.
	 */
	readonly kept?: Readonly<{ key: string, document: string }>

}

/**
 * A page or entry reading differently from another reading of it.
 */
export type Variation = {

	/**
	 * The address or name the source lists the page or entry under.
	 */
	readonly name: string

	/**
	 * The lines found in one of the two documents only; absent where either reading has no document to compare.
	 */
	readonly difference?: string

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Reads everything a pipe reads, without letting it call a model or write to the store.
 *
 * The pipe runs as it does when deployed, save for the model, which answers nothing, for the store, which is read
 * with the credentials of the server and drops every write, for the pages, which are fetched afresh, and for the
 * extraction allowances, which are lifted.
 *
 * A pipe that fails is reported on the console, and what it read until then is still returned.
 *
 * @param pipe The pipe to run
 * @param kept Whether each page read is also read as the deployed loader last kept it
 *
 * @returns A promise resolving to the readings of the run, keyed by record identifier
 */
export async function read(pipe: () => Promise<unknown>, kept: boolean): Promise<ReadonlyMap<string, Probed>> {

	const vault = createGCPVault();

	const readings = new Map<string, Promise<Probed>>(); // filled by the witness as the pipe reads

	return executor(
		bind(getPath, () => getPackage(import.meta.dirname)),
		bind(createVault, createGCPVault),
		bind(createStore, async () => dry(createSPARQLStore(createHTTPRepository({
			query: `https://graphdb.ec2u.net/repositories/data-${environment}`,
			fetch: createFetch(basic(
				await vault(`${environment}-gdb-server-usr`),
				await vault(`${environment}-gdb-server-pwd`)
			))
		}), {
			scope: { stats: true, depth: Infinity, limit: Infinity }
		}))),
		bind(createGoogleAI, () => {

			const ai = createGoogleAI({ apiKey: "probe" });

			ai.models.generateContent = async () => new GenerateContentResponse();

			return ai;

		}),
		bind(createWitness, () => (reading: Reading) => {
			readings.set(reading.id, probed(reading, kept));
		})
	)(() => unlimited(async () => {

		try {

			await pipe();

		} catch ( error ) { // a pipe failing on the answers it is refused has still read what there was to read

			console.error(`probe: pipe ended with <${error instanceof Error ? error.message : String(error)}>`);

		}

		// kept pages are read from the store while the execution lasts

		return new Map(await Promise.all([...readings].map(async ([id, reading]) => [id, await reading] as const)));

	}));

}

/**
 * Describes how the readings of a pipe differ.
 *
 * @param first The readings of the first of two runs a few minutes apart
 * @param second The readings of the second run, with the pages the deployed loader kept and the keys it recorded
 * @param earlier The readings of the last probe of the pipe on this workstation, if any
 *
 * @returns A report listing the pages and entries reading differently between the two runs, from the page the deployed
 * loader last kept or, failing that, from the key it recorded, and from the earlier probe, each with what differs
 */
export function report(

	first: ReadonlyMap<string, Probed>,
	second: ReadonlyMap<string, Probed>,
	earlier: Optional<ReadonlyMap<string, Probed>>

): string {

	const kept = new Map([...second].flatMap(([id, { kept }]) => kept === undefined ? [] : [[id, kept]]));

	const recorded = new Map([...second].flatMap(([id, { recorded, kept }]) =>
		recorded === undefined || kept !== undefined ? [] : [[id, { key: recorded }]]
	));

	return [

		`probe: ${second.size} read`,

		section("reading differently minutes apart", variations(first, second)),
		section("reading differently from what the deployed loader kept", variations(kept, second)),
		section("with a key other than the one the deployed loader recorded, and no kept page to compare",
			variations(recorded, second)
		),

		...(earlier === undefined ? ["no earlier probe on this workstation"] : [
			section("reading differently from the last probe on this workstation", variations(earlier, second))
		])

	].join("\n\n");


	function section(title: string, variations: readonly Variation[]): string {
		return [
			`${variations.length} ${title}`,
			...variations.map(({ name, difference }) => difference === undefined ? `  ${name}` : `  ${name}\n${
				difference.split("\n").map(line => `    ${line}`).join("\n")
			}`)
		].join("\n");
	}

}

/**
 * Finds the readings that differ between two reads of the same pages and entries.
 *
 * @param before The earlier readings, keyed by record identifier
 * @param after The later readings, keyed by record identifier
 *
 * @returns The later readings whose key differs from that of their earlier counterpart, each with what differs
 * between the two documents where both readings have one; readings with no counterpart are left out
 */
export function variations(

	before: ReadonlyMap<string, Pick<Probed, "key" | "document">>,
	after: ReadonlyMap<string, Probed>

): readonly Variation[] {
	return [...after].flatMap(([id, { name, key, document }]) => {

		const earlier = before.get(id);

		return earlier === undefined || earlier.key === key ? [] : [{
			name,
			...(earlier.document === undefined || document === undefined ? {} : {
				difference: difference(earlier.document, document)
			})
		}];

	});
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Reads a pipe twice, minutes apart, and compares the second reading with the first, with what the deployed loader
 * kept and with the last probe on this workstation, whose archive the second reading then updates.
 */
async function probe(pipe: () => Promise<unknown>, minutes: number, archive: string): Promise<string> {

	const first = await read(pipe, false);

	console.log(`probe: first read done, reading again in ${minutes} minutes`);

	await new Promise(done => setTimeout(done, minutes*60*1000));

	const second = await read(pipe, true);
	const earlier = await load(archive);

	// earlier reads of what this run did not reach are kept, as a run cut short reads fewer pages than there are

	await save(archive, new Map([...earlier ?? [], ...second]));

	return report(first, second, earlier);

}

async function probed({ name, key, recorded, document, kept }: Reading, compare: boolean): Promise<Probed> {

	// a kept page that cannot be read costs its own comparison, not the probe

	const before = compare ? await kept?.().catch(() => undefined) : undefined;

	return {
		name,
		key,
		...(recorded === undefined ? {} : { recorded }),
		...(document === undefined ? {} : { document }),
		...(before === undefined ? {} : { kept: before })
	};

}

async function load(archive: string): Promise<Optional<ReadonlyMap<string, Probed>>> {
	try {

		const entries: unknown = JSON.parse(await readFile(archive, "utf8"));

		return new Map(Object.entries(entries as Readonly<Record<string, Probed>>)); // ;(cast) written by save()

	} catch {

		return undefined; // no earlier probe, or one that can no longer be read

	}
}

async function save(archive: string, readings: ReadonlyMap<string, Probed>): Promise<void> {

	await mkdir(dirname(archive), { recursive: true });

	await writeFile(archive, JSON.stringify(Object.fromEntries( // an absent document is left out by JSON itself
		[...readings].map(([id, { name, key, document }]) => [id, { name, key, document }])
	)));

}

/**
 * Wraps a store so that it answers lookups and accepts every write without applying it.
 */
function dry(store: Store): Store {

	const client: StoreClient = {
		lookup: (request, scope) => store.lookup(request, scope),
		create: async ({ entry }) => entry,
		update: async ({ entry }) => entry,
		mutate: async ({ entry }) => entry,
		delete: async ({ entry }) => entry,
		insert: async ({ entry }) => entry,
		remove: async ({ entry }) => entry
	};

	return { ...client, observe: () => () => {}, execute: async task => task(client), close: () => store.close() };

}
