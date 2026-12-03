---
title: Record Provider
summary: Plan for reducing the facade of `sync` to sinks, with `crawl` supplying only what is specific to pages.
description: What a provider states, what leaves the facade of `sync`, what the change costs and what is still open.
---

`crawl` builds its own judging loop out of fourteen entry points of `sync`, which the facade offers to it alone. The
plan turns the dependency around: `sync` owns the one loop, and a module covering a kind of source hands it a provider
stating what that kind adds. The standing notes on both folders are in [`_.md`](_.md), and this plan closes three of
its open points: the twin keepers, the tracker as a sink and the extension surface of the `sync` facade.

# Open Points

- **Prober**: `crawl/probe.ts` keeps its answers through `recall`, `record`, `listing`, `entered` and `day`. It serves
  the Pavia pipe alone and judges nothing, so it is left out of the first pass and expected to get a private store of
  its own inside `crawl`. Whether that fits has to be confirmed before the entry points it uses become internal.
- **Success test**: page sinks disagree on what a successful attempt is, as `_.md` states. The plan hands the test to
  the sink as an option defaulting to "states at least one delta", so the events sink keeps counting a page yielding
  any payload as successful. The alternative, one test for every sink, changes how often such events pages are retried.
- **Counters of a provider**: failed requests never reach the loop, so `crawl` logs their count on a line of its own.
  Whether a provider should be able to add counters to the tally of the run instead is still to be decided.
- **Operator wording**: the run tally reads `entries of <…>` for every source once the loops are one. The project
  guidance and the `pipe-designer` skill quote `pages of <…>` and have to be reworded in the same change.

# Provider

A provider states how one kind of source differs from a plain list of entries. Every member but `id` is optional,
and a sink given no provider behaves as `roster()` does today, naming each record after the name of its entry.

| Member | States                                                         | For pages                              |
|--------|----------------------------------------------------------------|----------------------------------------|
| `id`   | The name of the record of an item                              | The address of the page, escaped       |
| `keep` | The deltas kept along with the record of an item               | The page as received                   |
| `drop` | The deltas a retired record takes with it                      | The retraction of the kept page        |
| `kept` | The item as it was last kept, read as items are read now       | The kept page, cleaned again           |

`kept` is what lets `sync` tell a change of the source from a change in how it is read. Given the earlier reading,
the loop re-keys the record without completing the entry, logs the difference on a second change in a row and shows
both readings to the witness. A provider with no `kept` gets none of the three, as entries read from records do today.

# Facade

`sync` offers `roster`, `filed`, `job`, `createWitness`, `unlimited` and `difference`, plus the type of a provider.
The record shape, its terms, the directory, the verdicts, the allowance and the record operations are all internal.

`crawl` offers `read`, a sink for pages built on `roster` with the page provider, and `prober`. The tracker handle
and `isRead` leave its facade, as no sink chains `judge()`, `admit()` and `attempted()` by hand any longer.

# Costs

- **Record shape**: the page record stops extending the record of `sync` and becomes a partial shape stated on the
  same resource, as the record of a failed request already is. The stored triples and the frozen names do not change.
- **One more lookup a run**: completing a record kept before pages were depends on the size of the kept page and on
  the outcome of the last failed request. `sync` no longer lists either, so `crawl` reads them for itself.
- **Offerings crawl**: it feeds leads and names its records itself. The `id` of the provider covers the naming, and
  the sink has to accept any scanned item with a function stating its address, rather than addresses alone.

# Steps

1. **Pin the target** in the tests first: the facade tests of both folders, the guard keeping `crawl` on the facade
   of `sync`, and the tests of the loop covering re-keying, the logged difference and the witness through `kept`.
2. **Move the loop**: extend `roster()` and its register with the provider, then rebuild the page support as a
   provider and a sink, with the page record as a partial shape and failed requests stated ahead of the loop.
3. **Move the page sinks** of units, offerings and events to the sink form, with the success test as an option.
4. **Narrow the facade** of `sync` to the entry points above, once the prober no longer needs the others.
5. **Reword** the project guidance and the `pipe-designer` skill for the unified tally, then fold what this plan
   settled into `_.md` and delete this file, so that the standing notes state the layout the code then has.
6. **Verify** against the store of `edge` before merging: `npm run probe` on one page pipe and one record pipe has to
   list nothing with a key other than the one the deployed loader recorded, and to retire no record of either.
