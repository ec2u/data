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

import { gunzipSync, gzipSync } from "node:zlib";
import { immutable } from "@grafctory/core/values";


/**
 * A source page as it was received, before anything is read from it.
 *
 * Holds what it takes to read the page again exactly as it was read the first time: the bytes served, the media type
 * they were served with, which may state their encoding, and the address they were served from, which the references
 * in the page are resolved against.
 */
export type Snapshot = {

	/**
	 * The address the page was served from, after any redirection.
	 */
	readonly location: string

	/**
	 * The media type the page was served with; absent if the source stated none.
	 */
	readonly media?: string

	/**
	 * The page as served, byte for byte.
	 */
	readonly body: Uint8Array<ArrayBuffer>

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Takes a snapshot of a page from the response serving it.
 *
 * @param url The address the page was asked for at, standing in for the one it was served from if the response
 * states none
 * @param response The response serving the page, whose body is read whole
 *
 * @returns A promise resolving to the snapshot of the page
 */
export async function snapshot(url: string, response: Response): Promise<Snapshot> {

	const media = response.headers.get("Content-Type");

	return immutable({
		location: response.url || url,
		...(media === null ? {} : { media }),
		body: new Uint8Array(await response.arrayBuffer())
	});

}

/**
 * Serves a snapshot again.
 *
 * The response states no address of its own: readers resolving references are to be given the `location` of the
 * snapshot.
 *
 * @param snapshot The snapshot to be served
 *
 * @returns A response carrying the page as it was first served, with the same media type
 */
export function replay({ media, body }: Snapshot): Response {
	return new Response(body, { headers: media === undefined ? {} : { "Content-Type": media } });
}

/**
 * Packs the body of a page for storage.
 *
 * @param body The page as served
 *
 * @returns The compressed body, encoded as text
 */
export function pack(body: Uint8Array<ArrayBuffer>): string {
	return gzipSync(body).toString("base64");
}

/**
 * Restores the body of a page from storage.
 *
 * @param content The body as {@link pack | packed}
 *
 * @returns The page as served
 *
 * @throws {@link !Error Error} If `content` is not a packed body
 */
export function unpack(content: string): Uint8Array<ArrayBuffer> {
	return new Uint8Array(gunzipSync(Buffer.from(content, "base64")));
}
