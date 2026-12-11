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
import { items } from "@grafctory/flow/feeds";


/**
 * Creates a task ending the feed once a signal is aborted.
 *
 * Items are emitted in source order until `signal` is aborted, and the feed then ends at once, even while the source
 * is still preparing its next item: that item is discarded, and the source is asked to close. A signal already aborted
 * empties the feed without drawing the source at all.
 *
 * > [!NOTE]
 * >
 * > - **Incremental**: items are emitted as they are drawn, and the feed ends as soon as the signal is aborted, which
 * >   bounds a feed in time where {@link take} bounds it in size.
 * > - **Streaming**: items are emitted one at a time, none retained.
 *
 * > [!CAUTION]
 * >
 * > A source busy preparing an item cannot be interrupted, only asked to close: an async generator closes once its
 * > pending step settles, so its clean-up runs then, after the feed has already ended.
 *
 * @typeParam V The type of items in the feed
 *
 * @param signal The signal bounding the feed in time, such as `AbortSignal.timeout(ms)`
 *
 * @returns A task yielding the items drawn before `signal` is aborted
 */
export function cutoff<V>(signal: AbortSignal): Task<V> {

	return source => items((async function* () {

		const iterator = source[Symbol.asyncIterator]();
		const listening = new AbortController();

		const aborted = new Promise<typeof Aborted>(resolve => signal.addEventListener(
			"abort", () => resolve(Aborted), { once: true, signal: listening.signal }
		));

		const state = { pending: false };

		try {

			// a draw is raced against the signal, which a for-await loop could not interrupt

			while ( !signal.aborted ) {

				const draw = iterator.next();

				state.pending = true;
				draw.then(() => state.pending = false, () => state.pending = false);

				const next = await Promise.race([draw, aborted]);

				if ( next === Aborted || next.done ) {
					return;
				} else {
					yield next.value;
				}

			}

		} finally {

			listening.abort();

			const closing = Promise.resolve(iterator.return?.());

			if ( state.pending ) { // a source busy preparing an item closes only once its pending step settles
				closing.catch(() => {});
			} else {
				await closing;
			}

		}

	})());

}


const Aborted = Symbol("aborted");
