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

import { AsyncLocalStorage } from "node:async_hooks";
import { base } from "@ec2u/data-shared";
import { integer } from "@grafctory/blue/number";
import { id, required, resource } from "@grafctory/blue/resource";
import { date } from "@grafctory/blue/string";
import { createNamespace, resolve } from "@grafctory/core/resource";
import { createStore } from "@grafctory/data-store";
import type { Task } from "@grafctory/flow";
import { items } from "@grafctory/flow/feeds";
import { service } from "@grafctory/gear";
import { log } from "@grafctory/tape";
import { day } from "./records.js";


/**
 * The fewest entries a source already held may have extracted in a day, however few it holds.
 */
const Floor = 10;

/**
 * The share of the entries held for a source that may be extracted in a day.
 */
const Share = 0.05;


/**
 * The terms spending records are stated with.
 *
 * Declared here rather than among the shared vocabularies, as nothing a record states is published.
 */
const terms = createNamespace(resolve(base, "terms#"), [
	"Spending",
	"day",
	"spent"
]);


const logger = log(import.meta.url);

const lifted = new AsyncLocalStorage<true>();


/**
 * What a sink states about an entry it is about to extract.
 */
export type Extraction = {

	/**
	 * The address or name the entry is known by.
	 */
	readonly entry: string

	/**
	 * The key computed for the entry by this run.
	 */
	readonly current: string

}

/**
 * The account of what a source had extracted today, shared by every run of the day.
 */
export type Ledger = {

	/**
	 * Retrieves the number of entries already extracted today.
	 */
	spent(): Promise<number>

	/**
	 * Records the number of entries extracted today, replacing the one recorded before.
	 *
	 * @param count The number of entries extracted today, including the ones already recorded
	 */
	spend(count: number): Promise<void>

}

/**
 * The extraction allowance of a source for a run.
 */
export type Allowance = {

	/**
	 * Creates a task admitting entries to extraction while the allowance lasts.
	 *
	 * Admitted entries are passed on in source order, each logged with what `describe` states about it; entries past
	 * the allowance are dropped and counted, with the feed drawn to its end all the same.
	 *
	 * @param describe Describes an entry for the log
	 *
	 * @returns A task passing on the entries the allowance admits
	 */
	admit<V>(describe: (entry: V) => Extraction | Promise<Extraction>): Task<V>

	/**
	 * Closes the allowance once the run has committed what it was admitted to extract.
	 *
	 * @throws {@link !RangeError RangeError} If any entry was refused, naming how many
	 */
	close(): void

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates the extraction allowance of a source for a run.
 *
 * Mirrors the floor under retractions: where the floor keeps a broken index from emptying the store, the allowance
 * keeps a source that suddenly looks all new, as an unstable one does on every run, from being extracted whole. A
 * source the store already holds may have at most the larger of 10 entries and 5% of the entries held extracted in
 * a day; a source the store does not hold yet is not limited, so a first harvest runs whole.
 *
 * The allowance is the day's, not the run's: every admitted entry is entered in the {@link Ledger} of the source
 * before it is passed on, so the retry of a failed run, a manual rerun or an overlapping attempt on the same day
 * finds what was already spent and spends nothing more, even after a run that was cut short. The account is read
 * anew for each entry, so runs overlapping in time share one allowance rather than spending one each, save for the
 * entries two of them enter at the very same moment, as the store offers no way to count them as one step.
 *
 * Entries past the allowance are left as they stand for a later day, while the run goes on to commit what it was
 * admitted to extract and whatever else it has to state. The sink then {@link Allowance.close closes} the allowance,
 * which fails the run if any entry was refused, so that it is reported like any other failed run.
 *
 * A run {@link unlimited lifted} by an operator is not limited either. Neither such a run nor a first harvest keeps an
 * account, so what it extracts is not charged to the day's allowance.
 *
 * @param options The options stating what the allowance is computed from
 * @param options.source The source the run extracts, as named in the log and in the failure
 * @param options.stored The number of entries the store holds for the source; zero leaves the run unlimited
 * @param options.ledger The account of what the source had extracted today; defaults to the one kept in the store
 *
 * @returns The allowance of `source` for the run
 */
export function allowance({

	source,

	stored,
	ledger = account(source)

}: {

	readonly source: string

	readonly stored: number | Promise<number>
	readonly ledger?: Ledger

}): Allowance {

	const unlimited = lifted.getStore() === true; // read as the sink is set up, inside the run the operator lifted

	const state = {

		admitted: 0, // counters of a single run, advanced as its one feed is drawn
		refused: 0

	};

	const limit = Promise.resolve(stored).then(stored => unlimited || stored === 0
		? Infinity
		: Math.max(Floor, Math.ceil(stored*Share))
	);

	/**
	 * Enters an entry in the day's account, if the account still has room for it.
	 *
	 * The account is read anew for each entry, so that what another run of the day spent in the meantime counts too,
	 * and is left alone once an entry was refused, as nothing a later entry could find there would admit it. An
	 * unlimited run keeps no account, as a first harvest would otherwise write it once per entry.
	 */
	async function enter(limit: number): Promise<boolean> {

		if ( limit === Infinity ) {

			return true;

		} else if ( state.refused > 0 ) {

			return false;

		} else {

			const spent = await ledger.spent();

			if ( spent < limit ) { // entered before the entry is passed on, so a run cut short is counted
				await ledger.spend(spent+1);
			}

			return spent < limit;

		}

	}

	return {

		admit: describe => entries => items((async function* () {

			for await (const entry of entries) { // a generator, as admission depends on how many entries came before

				const { entry: name, current } = await describe(entry);

				if ( await enter(await limit) ) {

					state.admitted++;

					logger.info`extracting <${name}> of <${source}>: key <${current}>`;

					yield entry;

				} else {

					state.refused++;

					logger.info`leaving out <${name}> of <${source}>: over the allowance of the day`;

				}

			}

		})()),

		close: () => {

			if ( state.refused > 0 ) {
				throw new RangeError(`exceeded extraction allowance of <${source}>: ${
					state.refused} entries left out after the ${state.admitted} admitted`);
			}

		}

	};

}

/**
 * The record of what a source had extracted on a day.
 *
 * Private bookkeeping of the loader, like the records of its entries: it belongs to no dataset and is no resource of the hub.
 */
function Spending() {
	return resource({

		space: terms,
		class: terms.Spending,

		name: "Extraction Spending",
		description: "The record the loader keeps of the entries it extracted from a source on a day."

	}, {

		id: id(),

		day: required(date, {

			name: "Spending Day",
			description: "The day the entries were extracted."

		}),

		spent: required(integer({ minInclusive: 0 }), {

			name: "Spending Count",
			description: "The number of entries extracted on the day."

		})

	});
}

/**
 * Creates the account of what a source had extracted today, as kept in the store.
 *
 * @param source The source the account is kept for
 *
 * @returns The ledger of `source`, reading and replacing its one record
 */
function account(source: string): Ledger {

	const store = service(createStore);

	const entry = resolve(base, `/allowances/${encodeURIComponent(source)}`);
	const today = day();

	return {

		spent: async () => {

			const record = await store.lookup({ entry, shape: Spending, model: { day: {}, spent: {} } });

			return record?.day === today ? record.spent : 0;

		},

		spend: async count => {

			await store.insert({ entry, shape: Spending, state: { id: entry, day: today, spent: count } });

		}

	};

}

/**
 * Runs a task with extraction allowances lifted.
 *
 * Meant for the one run an operator asks for after establishing that a source really changed as a whole: every
 * allowance created while `task` runs admits whatever it is offered.
 *
 * @param task The task to run
 *
 * @returns The outcome of `task`
 */
export function unlimited<T>(task: () => Promise<T>): Promise<T> {
	return lifted.run(true, task);
}
