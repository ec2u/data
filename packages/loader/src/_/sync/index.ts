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
 * A scheduled pipe reads its whole source on every run, while only what changed since the last run is worth
 * completing again, at the cost of a model call for each entry. This module lets a sink skip what did not change,
 * whatever the source is made of, and bounds what a source that keeps looking changed can spend.
 *
 * - **Memory**: a sink keeps one private record for each entry it reads, stating the key it was read under and how
 *   its recent completions went. What reads as its record states is skipped at the cost of a comparison.
 * - **Stability**: an entry that changed once was edited and is completed at once. An entry that changes on every
 *   reading is unstable: it is completed at growing intervals.
 * - **Failures**: a completion yielding nothing is tried again at growing intervals rather than on every run.
 * - **Limits**: a source the store already holds may have only a small share of its entries completed in a day. A run
 *   going past that share commits what it was admitted to complete and then fails, unless an operator lifted the limit.
 * - **Retirement**: records the source no longer lists are retracted, unless so many are missing at once that the
 *   scan itself is more likely to be broken than the source to have been emptied.
 * - **Observation**: every reading is shown to a witness the execution may bind, so that a pipe can be probed for
 *   what it reads, and for what reads differently between two runs, without calling a model or writing to the store.
 *
 * | Entry point           | Purpose                                                                                 |
 * |-----------------------|-----------------------------------------------------------------------------------------|
 * | {@link roster}        | Creates the sink keeping resources in line with the entries a pipe reads from its source |
 * | {@link filed}         | Names the source the entries of a pipe are filed under                                  |
 * | {@link job}           | Runs a pipe from an endpoint, lifting its allowances where the call asks for it         |
 * | {@link createWitness} | Observes what pipes read; bound by an execution to see it without changing what they do |
 * | {@link unlimited}     | Runs a task with the completion allowances lifted, as a probe of a pipe does            |
 * | {@link difference}    | Describes how two readings of a text differ                                             |
 *
 * A module extending the support to one kind of source, as `crawl` does for web pages, builds on a second group of
 * entry points, which no sink needs:
 *
 * | Entry point                                          | Purpose                                                    |
 * |------------------------------------------------------|------------------------------------------------------------|
 * | {@link Memory}, {@link terms}, {@link directory}     | The record of an entry, to be extended with what a kind adds |
 * | {@link entered}                                      | Names the record of an entry after the name it is listed under |
 * | {@link listing}, {@link recall}                      | Reads the records the store holds for a source             |
 * | {@link stated}, {@link record}, {@link delist}       | States and retires records                                 |
 * | {@link assess}, {@link standing}, {@link attempted}  | Judges a reading against its record and records an attempt |
 * | {@link allowance}                                    | Admits to completion what the source may still spend today |
 * | {@link day}                                          | Dates records                                              |
 *
 * Records are private bookkeeping of the loader: they belong to no dataset, and nothing they hold is ever published.
 * Sources made of web pages are kept through the `crawl` module, which adds what only a fetched page allows.
 *
 * @module
 */

export { allowance, unlimited } from "./allowance.js";
export { difference } from "./difference.js";
export { type Entry, roster } from "./entries.js";
export { directory, entered, filed, Memory, type Stored, terms } from "./index.core.js";
export { job } from "./jobs.js";
export { day, delist, listing, recall, record, stated } from "./records.js";
export { assess, attempted, type Standing, standing } from "./verdict.js";
export { createWitness, type Reading, type Witness } from "./witness.js";
