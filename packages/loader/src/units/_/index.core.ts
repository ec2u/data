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

/**
 * Reconciliation of unit leads with the units they name.
 *
 * Discovery agents call the reconciler for a lead none of their own keys binds to a stored report yet, and get back the
 * unit the lead belongs to, an existing one or a new one. A lead is thus reconciled once, when its agent first meets
 * it, and every later scan finds its report through the agent's own key. Curation never calls it, as the reports it
 * works on are already bound to their units by the discovery agents stating them.
 *
 * Matching runs as a cascade, from the cheapest test to the costliest, and stops at the first that settles the lead:
 *
 * - **Shared identifiers**: a key naming a unit beyond a single source, such as a national number, a HAL or ROR
 *   identifier, the address of a register record or a unit homepage, settles the lead with one index lookup
 * - **Scoring**: the lead is compared with the units of its university only, and of its parent where it hints at one,
 *   on names in every language stated, acronym, homepage host and parent; a high score is a match, a low score a new
 *   unit, and only the band between them goes further
 * - **Judgement**: the model picks one of the few candidates left, or none, and its answer is kept against a digest of
 *   the lead, so that an unchanged lead never asks the model the same question twice
 *
 * Robustness comes before recall. A lead in doubt names a new unit, as a wrong match merges two real units beyond clean
 * repair, while a missed one leaves a visible duplicate a later merge can settle. Each binding records how it was made,
 * so that bindings by score or by judgement can be reviewed and made again without touching those by identifier.
 *
 * Cost stays low because the match keys of each unit are kept in an index of the reconciler's own, updated from its
 * reports, so that matching never scans reports, and because a scan of an unchanged source reconciles nothing at all.
 *
 * Two agents meeting the same new unit at once may still name it twice: reconciling one lead at a time per university
 * would prevent it, at the cost of throughput, and the merge pass settles it otherwise.
 *
 * @module
 */

import type { Reference } from "@grafctory/qest/state";
import type { UnitFragment } from "./index.js";


/**
 * Unit reconciler.
 *
 * Names the unit a lead belongs to, matching it against the units its university already holds.
 *
 * @param university The university the lead belongs to
 * @param fragment The facts the lead states
 *
 * @returns A promise resolving to the identifier of the matching unit, or of a new unit where none matches
 */
export type Reconciler = (university: Reference, fragment: UnitFragment) => Promise<Reference>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a unit reconciler.
 *
 * @returns A reconciler matching leads against the units held in the store
 */
export function createReconciler(): Reconciler {
	return async () => {
		throw new Error("unimplemented unit reconciliation");
	};
}
