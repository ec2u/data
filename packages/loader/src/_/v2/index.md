---
title: Incremental Pipes
summary: What the support for incremental pipes takes, what it yields and what it has to guarantee.
description: The input, the memory and the output of an incremental run, the goals they serve and the pipeline between.
---

The one goal is to bring the store in line with a source as quickly and robustly as possible. Quickly means with the
least computation, model calls above all. Robustly means that degraded conditions and punctual errors, whether of the
source, of the model or of the run itself, never cost data, never cost a whole source of model calls and heal alone.

The support is a framework, not a pipe: the stages, their order and their decisions are the same for every source. What
differs from one kind of source to another, such as web pages or shared folders, is supplied by a plug-in for that
kind, and what differs from one source to another by the pipe. Neither restates anything the framework decides.

# Inputs and Output

A run reconciles the scan of a source with what the store holds for it, into one stream of deltas. The scan is a feed.
What the store holds is loaded once, as the run starts, and looked up by key as the scanned items go by.

| Flow   | What                   | Each item states                                                                |
|--------|------------------------|---------------------------------------------------------------------------------|
| input  | the scan of the source | its key, its status and, where available, its digest, content and received copy |
| lookup | the store as it stands | its key, the digest and date of its last attempt, its counts, what it stated    |
| output | the deltas to commit   | a resource to state, a resource to retract or an update to what is stored       |

- **Scanned items carry a status**: available or unavailable. The original pipe design lacked it, so an unavailable
  item could only be dropped from the scan, where it read as a removal, or passed on, where it read as content.
- **Stored items are loaded once**: one query as the run starts, awaited by the first item that needs its answer, so the
  scan is not held back by it. A stored item is a key, a digest, a few counters and the identifiers of the resources it
  stated. The set is the only memory a run has of earlier ones: it pairs items, tells one scanned twice, counts what is
  held and shows what the scan never named, with nothing more asked of the store along the way.
- **Deltas are the only lasting effect**: a run writes nothing but the stream it yields, bookkeeping included, save
  for the count of the items that went to the model today. Dropping the stream gives a dry run, and committing it in
  order keeps the store consistent wherever the run was cut short, as nothing in it claims what was not written.

Pairing a scanned item with what is stored under its key gives every case a run has to decide but the last, which
shows only once the scan is over. Each of the goals below governs one or more of the cases, as the pipeline states.

| Scanned                 | Stored  | Outcome                                                        |
|-------------------------|---------|----------------------------------------------------------------|
| available               | absent  | new: extracted and stated                                      |
| available, same digest  | present | current: nothing to do, unless its last extraction failed      |
| available, other digest | present | changed: extracted again, unless goals 2 and 3 say otherwise   |
| unavailable             | present | kept as it stands, with nothing written                        |
| unavailable             | absent  | nothing to state, scanned again on the next run                |
| absent                  | present | gone: retracted, unless goal 5 says the scan cannot be trusted |

# Open Points

- **Statuses**: whether available and unavailable are enough, or a source may also state that an item is unchanged
  without serving it, as a conditional request does. Each further status adds a row to the cases and to every test.
- **Kept copies**: goals 2 and 3 need what an item was last extracted from, so the framework keeps every item as
  received, whatever the kind of source. Whether copies load with the stored set or are fetched on a changed digest
  is open, and so is a bound on what one copy may weigh.
- **Retracting by identifier**: a record keeps the identifiers of the resources its item stated, while a retraction
  names the shape of the resource too. Whether records keep the shape of each, or the pipe states the shapes its
  resources may take, is open.
- **Records without identifiers**: records kept before they named the resources stated name none, so nothing would
  retract what their items stated. They need a migration, or the identifiers derived from the key as pipes do now.
- **Successful attempt**: some sinks take an extraction as successful when it states a resource, the events sink when it
  yields any payload. The pipeline needs one test, or an option, and either changes how often pages are tried again.
- **Overlapping runs**: two runs of a source on one day share one count of the day through the store, and may both
	let items past the cap at once. Whether that is acceptable for good has to be stated rather than left as it happens.
- **Count of the day**: cap writes to the store how many items of the source went to the model today, one more for
  each item let through, so that the runs of one day share it and a run cut short is counted. It is the one write
  outside the stream, and counting the attempts stored under the day in its place would remove it altogether.
- **Late failures**: content may be loaded only when an item reaches its extraction, so that a source stating a digest
  without serving the content is read no further for current items. A load failing there comes after hold let the
  item through: it still counts as an unavailable item, and whether extract or the plug-in says so is open.
- **Unavailable for good**: an item that stays unavailable is skipped on every run and never retracted, as nothing
  counts how long it has been so. Only `read()` can tell an item that is down from one that is gone, by reading the
  second into nothing, which leaves it out of the scan. Whether that is enough, or the framework should count how long
  an item stays unavailable and give up on it, is to be decided.
- **Prober**: it remembers whether a source has a page and reconciles nothing, so it is no part of this pipeline. It has
  to live beside it without keeping the internals of the support exposed, which is what it costs at present.
- **Names**: stored items are bound to the EC2U base and kept under names chosen for pages, and logs speak of pages and
  extraction. Neutral names mean a migration of the store and a rewording of the guidance, apart from this design.

# Goals

Computation is minimised by deciding as much as possible from an item and what is stored for it, before any model call.

1. **Current items cost a comparison**: an item scanned under the digest it is stored with, and last extracted with
	 resources, goes to no model call and yields no delta, save to start again a count of changes in a row. A run over
	 an unchanged source thus costs the scan, one query and one comparison for each of its items.
2. **A change of the code is no change of the source**: where the way items are read, cleaned or digested changed,
	 the kept copy of an item is digested again with the current code. Where that gives the new digest, only the code
	 changed: the stored digest is updated, and nothing the model extracted goes to it again.
3. **Noise is no edit**: an item whose content changes on run after run is unstable rather than edited. Its first two
	 changes in a row are extracted at once, and further ones only 1, 2, 4 … up to 30 days after the last extraction,
	 until one run finds it unchanged. It is shown with what differs between two readings, so its reading can be fixed.

Robustness is a matter of never reading a fault as a fact about the source, and of bounding what a fault can cost.

4. **A punctual error touches one item**: an item that is unavailable, or whose extraction yielded nothing, is never
	 content, a change or a removal. The first leaves the store as it is, with nothing written. The second is tried
	 again only 1, 2, 4 … up to 30 days after that attempt, doubling with each failure in a row, until one succeeds.
5. **A degraded scan retracts nothing**: where the scan lists far fewer items than the store holds for the source,
	 more than a source plausibly drops at once, the scan is taken as broken. The run still states what it read and
	 leaves the missing items alone. A source renaming its items lists as many as ever, and is trusted.
6. **A degraded source spends little**: a source that suddenly looks all new sends to the model, over all the runs of
	 a day, no more than the larger of 10 items and 10% of those stored for it. A source with nothing stored yet has no
	 cap. A run capping items commits everything else, then fails for an operator to judge.
7. **An interrupted run loses nothing**: the update recording an attempt follows the deltas of that attempt, so a run
	 cut short never leaves the store claiming what was not stated, and the next run takes up where it was left.

# Pipeline

The support is one sink. A pipe hands it the addresses of its items and the plug-in extracting them, and gets
back a census of the items by verdict. The scan feeds two branches, joined at the commit. The first decides and
extracts the items the scan lists, each as soon as it is yielded, with the stored set loading beside them. The second
retracts what the scan no longer lists: it alone waits for the scan to end, so it holds back nothing but its own work.

Every feed carries items of one type. The scan yields scanned items. From the lookup to the commit, every feed of the
first branch carries the same item type, holding all that is known about an item so far, with one item for each key
the scan yields. A stage decides what becomes of the items its one goal concerns: it gives each a verdict, with the
changes the verdict calls for, and passes every item on. An item once decided skips every later stage and never
reaches the model. The second branch yields an unlisted item for each key the store holds and the scan never yielded.

The run is drawn as a UML activity diagram in [`index.puml`](index.puml). Each step states what it does, and each
flow the type it carries, as written down in [`index.ts`](index.ts). A step also states in blue what it reads from
the store and in red what it writes to it, in purple what the plug-in supplies, in teal what the pipe supplies and in
amber what it warns of. The table maps steps to goals and verdicts, and the notes state what the diagram cannot show.

| Stage   | Goal | What it does                                                 | Verdict               | Yields     |
|---------|------|--------------------------------------------------------------|-----------------------|------------|
| scan    |      | yields every item the source lists, available or unavailable |                       | `Scanned`  |
| lookup  |      | pairs each item with what is stored, dropping repeats        |                       | `Item`     |
| hold    | 4    | skips unavailable items: nothing is written                  | held                  | `Item`     |
| match   | 1    | skips items under their stored digest, unless last failed    | matched               | `Item`     |
| rekey   | 2    | skips items only the code changed, updating their digest     | rekeyed               | `Item`     |
| pace    | 3    | postpones items changing three times in a row or more        | paced                 | `Item`     |
| defer   | 4    | postpones items whose last extraction stated nothing         | deferred              | `Item`     |
| cap     | 6    | holds back items past the cap of the day for the source      | capped                | `Item`     |
| extract |      | hands each item left to the plug-in, attaching its resources | extracted, or dropped | `Item`     |
| record  | 7    | updates what is stored for each item, after its resources    |                       | `Item`     |
| cross   |      | crosses out stored keys as scanned, yielding those left      |                       | `Unlisted` |
| spare   | 5    | keeps them all if the scan listed far fewer keys than held   | spared                | `Unlisted` |
| retire  |      | retracts each one left, its resources before its record      | retired               | `Unlisted` |
| settle  |      | writes the changes of every item, through `settle()`         |                       | `Tally`    |
| count   |      | counts the items by verdict                                  |                       | `Census`   |

The lookup, the extraction, cross and the commit serve no goal of their own: they are the frame the filters hang
on. The filters of the first branch come cheapest first and the model after them. The second branch waits for
the scan to end, as only a scan drawn to its end can tell what it never named, and a scan cut short retracts nothing.
Spare comes before retire, so that a broken scan is caught before anything goes.

The commit joins the branches and feeds every item to two steps side by side. Settle writes the changes of each
item in the order the item states them, whatever the branch, through the standard `settle()` sink of
`@grafctory/data-store`, which yields a tally of the writes by outcome. Count yields a census of the items by verdict,
the account of the run. The run fails if any item was capped, though only once settle has written everything else.

- **One piece of state, loaded once**: the lookup and cross read the same stored set, each on its own branch and
  with no query of its own. The lookup drops a key it has already seen. Cross works on a copy of the stored keys,
  crossing each one out as the scan lists it, so it holds no more than the store already does and shrinks as the
  scan goes. What is left once the scan is over is what it never listed. Neither branch tells the other anything.
  Cap takes the count of the items stored from the same set. Beyond it, only rekey and cap touch the store: the
  first reads the kept copies of the few items reaching it undecided, the second reads and writes how many items of
  the source went to the model today. No other stage before the commit keeps or asks for anything at all.
- **Warnings name what an operator can act on**: an item changed twice in a row, an item the model stated nothing for
  and a scan too broken to retract from. An unavailable item is warned of at the scan, with the reason `read()` gives,
  as only `read()` knows why. An item named again by the scan is no warning, as directories listing one item under
  several sections are common. Neither is a postponed or capped item: a capped item fails the run by itself.
- **Deciding is pure**: the verdict of an item, the days an item waits, the cap of a source for the day and the point
  where a scan stops being trusted are functions of an item, a count and a day, tested apart from any store or model.
- **Observation reads the items**: a probe is this pipeline with extractions answered empty and the commit dropped,
  comparing the items of two runs. It shows what a deployed run would decide, at no cost and with nothing written.

# Plug-ins

A source supplies the framework with what it alone knows, and nothing more. The pipe lists the addresses of the items
of its source, as its crawl finds them. A plug-in supplies three functions, written once for a kind of source and
shared by every pipe reading sources of that kind.

| Supplied by | What                                                                         | Used by the stage |
|-------------|------------------------------------------------------------------------------|-------------------|
| pipe        | the addresses of the items of the source                                     | scan              |
| plug-in     | `receive()`: an address into the item as received, or the failed request     | scan              |
| plug-in     | `read()`: an item as received into its key, status, digest and content       | scan, rekey       |
| plug-in     | `extract()`: the content of an item into the resources it states             | extract           |
| data-store  | writing the changes and counting them by outcome                             | settle            |
| framework   | every decision and verdict, what is kept and stored, the census, the failure | all the others    |

- **Pipes stay thin**: a pipe states where the items of its source are listed and nothing about fetching them. How
  many requests run at once, and how a failed request is told apart, are settled once for each kind of source.
- **`read()` serves new and kept items alike**: the framework keeps each extracted item as received, and reads the
  kept copy with the same function as a new one. A change of the code reading items is thus told from a change of the
  source with no function of its own, for every kind of source. Receiving is never repeated for a kept copy.
- **Failures stay with the plug-in**: what makes an item unavailable, how the reason is worded, and whether the source
  says an item is gone depend on the kind of source. `receive()` hands a failed request on as received, and `read()`
  tells what it means. The framework needs only the status, so such an item is never taken as content or a removal.
- **What an item stated is recorded, not derived**: the framework stores the identifiers of the resources each
  extraction states. An extraction stating fewer than the last retracts the rest, and a retired item retracts all of
  them, so no function names them from the key.
- **A plug-in decides nothing**: it fetches and reads items and states their resources, and never tells whether one
  is current, changed, due or capped. Web pages are one plug-in, with no verdicts and no census of their own.
