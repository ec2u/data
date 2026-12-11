/*
 * Copyright © 2026 Metreeca srl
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

import type { Task } from "@grafctory/flow";
import { cutoff } from "./cutoff.js";


/**
 * Creates a task running a task under a signal bounding it in time.
 *
 * The items `task` yields are emitted until `signal` is aborted, and the feed then ends at once, closing `task` and
 * the feed it draws from, as {@link cutoff} does for the feed as a whole: the bound covers the stage `task` stands for,
 * and reads as such where a pipeline bounds a single stage.
 *
 * @typeParam V The type of items in the feed
 * @typeParam R The type of items `task` yields
 *
 * @param signal The signal bounding `task` in time, such as `AbortSignal.timeout(ms)`
 * @param task The task to bound
 *
 * @returns A task yielding the items `task` yields before `signal` is aborted
 */
export function within<V, R>(signal: AbortSignal, task: Task<V, R>): Task<V, R> {

	return feed => feed(cutoff(signal))(task)(cutoff(signal));

}
