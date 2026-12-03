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

/**
 * Page reading tools that serve any consumer of `@grafctory/mime-xml` and are kept here until that package offers them.
 *
 * Nothing in this module knows about the hub or its sources. Each tool is meant to leave this incubator once the
 * package covers it, along the path stated for it below, and the module itself is to be removed once it holds nothing.
 *
 * | Tool           | Purpose                                                    |
 * |----------------|------------------------------------------------------------|
 * | {@link base}   | Finds the address the references of a node resolve against |
 * | {@link unsign} | Drops the signatures of Facebook image addresses           |
 *
 * **`base()`** – the package resolves the base of a node by itself, for `link()` and `focus()`, and more faithfully
 * than the copy kept here: it resolves each `xml:base` against the ones stated further up and returns a `URL`, while
 * the copy returns the nearest one as stated. Making it public is asked for by `grafctory/mime#8`. Once a release
 * carries it, the site rules of the loader import it from the package and read the address from the `URL` it returns.
 *
 * **`unsign()`** – a signature drawn anew for each page view is noise of the kind `denoise()` clears by itself
 * wherever it appears, as it does for the e-mail addresses Cloudflare obfuscates, rather than noise peculiar to a
 * source. Moved next to that rule and applied by default, it leaves the cleaners of the loader with their site rules
 * alone. To match the built-in rule, it should hand back the tree it was given, uncopied, where no address is signed.
 *
 * A change to either tool changes how stored pages read, so the pages kept by the loader are keyed again on the next
 * run of each pipe; the run extracts nothing, as long as the tool reads an unchanged page as it did before.
 *
 * @module
 */

export * from "./base.js";
export * from "./denoise.js";
