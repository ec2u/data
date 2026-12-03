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
 * Incremental synchronisation of a store with sources made of web pages.
 *
 * Builds on the `sync` module, which skips what did not change and bounds what a run may spend, adding what only a
 * fetched page allows.
 *
 * - **Evidence**: each page is kept as it was received. A change to how pages are cleaned is thus told from a change
 *   to the page itself, and replaces the recorded key without extracting anything again.
 * - **Stability**: a page that changes on every reading is logged with the difference between its last two readings.
 * - **Failures**: a request the source fails to serve is recorded as such and is never read as content, as a change or
 *   as a removal.
 *
 * | Entry point     | Purpose                                                                         |
 * |-----------------|---------------------------------------------------------------------------------|
 * | {@link read}    | Fetches source pages, keeping each as received and stating why a request failed |
 * | {@link tracker} | Keeps the pages of a source: judges, admits, records and retires them           |
 * | {@link prober}  | Remembers whether a source has a page, asking for it without reading it         |
 *
 * @module
 */

export type { Failure } from "./failure.js";
export { type Prober, prober } from "./probe.js";
export { type Cleaner, type Failed, isRead, type Read, read } from "./read.js";
export type { Snapshot } from "./snapshot.js";
export { type Judged, type Tracker, tracker } from "./track.js";
