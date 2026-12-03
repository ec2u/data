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
 * Incremental synchronisation of a store with the sources its pipes read.
 *
 * A scheduled pipe reads its whole source on every run, while only what changed since the last run
 * is worth extracting again, at the cost of a model call for each page or entry. This module lets a
 * sink skip what did not change, and bounds what a source that keeps looking changed can spend.
 *
 * - **Memory**: a sink keeps one private record for each page or entry it reads, stating the key it was read under
 *   and how its recent extractions went. What reads as its record states is skipped at the cost of a comparison.
 * - **Stability**: a page that changed once was edited and is extracted at once. A page that changes on every reading
 *   is unstable: it is extracted at growing intervals and logged with the difference between its last two readings.
 * - **Evidence**: each page is kept as it was received. A change to how pages are cleaned is thus told from a change
 *   to the page itself, and replaces the recorded key without extracting anything again.
 * - **Failures**: a request the source fails to serve is recorded as such and is never read as content, as a change or
 *   as a removal. An extraction yielding nothing is tried again at growing intervals rather than on every run.
 * - **Limits**: a source the store already holds may have only a small share of its entries extracted in a day. A run
 *   going past that share commits what it was admitted to extract and then fails, unless an operator lifted the limit.
 * - **Retirement**: records the source no longer lists are retracted, unless so many are missing at
 *   once that the scan itself is more likely to be broken than the source to have been emptied.
 * - **Observation**: every reading is shown to a witness the execution may bind, so that a pipe can be probed for
 *   what it reads, and for what reads differently between two runs, without calling a model or writing to the store.
 *
 * | Entry point           | Purpose                                                                                 |
 * |-----------------------|-----------------------------------------------------------------------------------------|
 * | {@link read}          | Fetches source pages, keeping each as received and stating why a request failed         |
 * | {@link tracker}       | Keeps the pages of a source: judges, admits, records and retires them                   |
 * | {@link roster}        | Keeps the entries read from source records: completes, records and retires them         |
 * | {@link prober}        | Remembers whether a source has a page, asking for it without reading it                 |
 * | {@link job}           | Runs a pipe from an endpoint, lifting its allowances where the call asks for it         |
 * | {@link createWitness} | Observes what pipes read; bound by an execution to see it without changing what they do |
 * | {@link unlimited}     | Runs a task with the extraction allowances lifted, as a probe of a pipe does            |
 * | {@link difference}    | Describes how two readings of a page differ                                             |
 *
 * Records are private bookkeeping of the loader: they belong to no dataset, and nothing they hold is ever published.
 *
 * @module
 */

export { unlimited } from "./allowance.js";
export { difference } from "./difference.js";
export { type Completion, type Entry, type Roster, roster } from "./entries.js";
export type { Failure } from "./failure.js";
export { job } from "./jobs.js";
export { type Prober, prober } from "./probe.js";
export { type Cleaner, type Failed, isRead, type Read, read } from "./read.js";
export { filed } from "./records.js";
export type { Snapshot } from "./snapshot.js";
export { type Judged, type Tracker, tracker } from "./track.js";
export { createWitness, type Reading, type Witness } from "./witness.js";
