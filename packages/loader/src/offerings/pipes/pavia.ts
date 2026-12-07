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

import { getAcademicYear, offerings } from "@ec2u/data-shared/offerings/index.js";
import { isArray, opt, type Optional } from "@grafctory/core";
import { resolve } from "@grafctory/core/resource";
import { immutable } from "@grafctory/core/values";
import { pipe } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { toArray } from "@grafctory/flow/sinks";
import { flat, fork, map } from "@grafctory/flow/tasks";
import { service } from "@grafctory/gear";
import { createVault } from "@grafctory/gear/vault";
import { xml, xpath, type XPath } from "@grafctory/mime-xml";
import { settle } from "@grafctory/data-store";
import { fetch } from "@grafctory/data-url";
import { reject } from "@grafctory/http/reject";
import { log } from "@grafctory/tape";
import { execute } from "../../index.core.js";
import { prober } from "../../_/v1/crawl/index.js";
import { type CourseDraft, type Draft, type ProgramDraft, sync } from "../sinks/sync.js";
import { courses, type OfferRecord, type Page, pages, program, programs, qualify } from "./pavia.core.js";


const Pipeline = "/offerings/pavia";

const Source = resolve(offerings.id, "pavia");

const OfferURL = "https://studentionline.unipv.it/e3rest/api/offerta-service-v1/offerte/";

const PlanURL = "base-offerings-pavia-url";
const PlanUser = "base-offerings-pavia-usr";
const PlanPassword = "base-offerings-pavia-pwd";

const PageSize = 100; // the number of programs read from ESSE3 at a time

const retrieval = 10; // the number of programs harvested at the same time // !!! as option


const logger = log(import.meta.url);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

if ( import.meta.main ) {
	await execute(Pavia);
}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Harvests the programs and courses Pavia offers in the current academic year.
 *
 * Reads the programs ESSE3 lists for the academic year current at retrieval, switching in August, page by page until a
 * short page closes the listing, then the teaching plan UGov exports for each of them. A teaching plan that fails to
 * load is logged and lists no course, leaving the retraction floor to keep the courses of failed plans from being
 * retracted wholesale. Programs and courses are linked to their catalogue pages where the catalogue confirms them, and
 * qualified as {@link programs} and {@link courses} describe, before being stated.
 *
 * The answers of the catalogue are kept across runs, whatever becomes of the run. A request the catalogue fails to
 * serve leaves a link as it last stood, rather than dropping it or swapping it for the page of an older cohort.
 *
 * @returns A promise resolving to a tally of what the run did
 */
export async function Pavia() {

	const vault = service(createVault);

	const offer = Number.parseInt(getAcademicYear(new Date()).slice(0, 4), 10);

	const [url, user, password] = await Promise.all([vault(PlanURL), vault(PlanUser), vault(PlanPassword)]);
	const authorization = `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

	const probes = prober({ pipeline: Pipeline });

	const harvests = await pipe(
		(items(await listing(offer)))
		(fork(retrieval, records => pipe(
			(items(records))
			(map(harvest))
		)))
		(toArray())
	);

	const stated = programs(harvests.flatMap(({ program }) => program === undefined ? [] : [program]));
	const taught = qualify(harvests.flatMap(({ courses }) => courses), stated);

	await pipe( // what the catalogue answered is kept whatever becomes of the run, so later runs go by it
		(probes.deltas())
		(settle())
	);

	return pipe(
		(items<Draft>([...stated, ...taught]))
		(sync(Source, {
			pipeline: Pipeline
		}))
	);


	async function harvest(record: OfferRecord): Promise<{

		readonly program?: { readonly draft: ProgramDraft, readonly cohort?: number }
		readonly courses: readonly CourseDraft[]

	}> {

		const page = await first(pages(record));
		const draft = program(record, page?.url);

		const { cdsCod, aaOffId } = record;

		const plans = cdsCod !== undefined && cdsCod !== null && aaOffId !== undefined && aaOffId !== null
			? await teaching(cdsCod, aaOffId)
			: [];

		const located = await Promise.all(plans.flatMap(courses).map(async ({ draft, page }) =>
			page !== undefined && await probes.resolves(page.probe) === true ? immutable({ ...draft, url: [page.url] }) : draft
		));

		if ( draft === undefined ) {
			logger.warning`malformed program <${cdsCod}>`;
		}

		return immutable({

			...opt(draft, draft => ({ program: { draft, ...opt(page?.cohort, cohort => ({ cohort })) } })),

			courses: located

		});

	}

	/**
	 * Finds the first page the catalogue confirms, going by its last answer where a request fails.
	 *
	 * Ends with no page at a page the catalogue never answered about, as walking on could skip the page that exists.
	 */
	async function first<P extends Page>([page, ...rest]: readonly P[]): Promise<Optional<P>> {

		if ( page === undefined ) {

			return undefined;

		} else {

			const present = await probes.resolves(page.probe);

			return present === undefined ? undefined
				: present ? page
					: first(rest);

		}

	}

	async function teaching(code: string, year: number): Promise<readonly XPath[]> {
		return pipe(
			(items([new Request(url, {

				method: "POST",

				headers: {
					"Accept": "text/xml",
					"Content-Type": "text/xml",
					"Authorization": authorization
				},

				// the UGov SOAP request exporting the teaching plan of a program for an offer year

				body: `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Header/><soap:Body>`
					+`<ws:ProgrammazioneDidattica xmlns:ws="http://ws.di.u-gov.cineca.it/">`
					+`<parametriEsportazioneProgrammazioneDidattica>`
					+`<aaOffId>${year}</aaOffId>`
					+`<cdsCod>${code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</cdsCod>`
					+`</parametriEsportazioneProgrammazioneDidattica>`
					+`</ws:ProgrammazioneDidattica></soap:Body></soap:Envelope>`

			})]))
			(fetch(reject()))
			(xml())
			(xpath())
			(toArray())
		);
	}

}


/**
 * Reads the ESSE3 programs offered in a year, page by page until a short page closes the listing.
 */
async function listing(offer: number, start = 0): Promise<readonly OfferRecord[]> {

	const page = await pipe(
		(items([`${OfferURL}?aaOffId=${offer}&start=${start}&limit=${PageSize}`]))
		(fetch(reject()))
		(flat(map(async response => opt(await response.json(), (json: unknown) => isArray<OfferRecord>(json) ? json : []) ?? [])))
		(toArray())
	);

	return page.length < PageSize ? page : [...page, ...await listing(offer, start+PageSize)];

}
