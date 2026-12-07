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

| Flow   | What                   | Each item states                                                             |
|--------|------------------------|------------------------------------------------------------------------------|
| input  | the scan of the source | its key, its status and, where available, its digest and its content            |
| lookup | the store as it stands | its key, the digest it was last completed under and how its last attempts went  |
| output | the deltas to commit   | a resource to state, a resource to retract or an update to what is stored       |

- **Scanned items carry a status**: available or unavailable. The original pipe design lacked it, so an unavailable
  item could only be dropped from the scan, where it read as a removal, or passed on, where it read as content.
- **Stored items are loaded once**: one query as the run starts, awaited by the first item that needs its answer, so
  the scan is not held back by it. A stored item is a key, a digest and a few counters, and the set is the only
  memory a run has of earlier ones: it pairs items, tells one scanned twice, counts what is held and shows what the
  scan never named, all from the answer to that one query and with nothing more asked of the store along the way.
- **Deltas are the only lasting effect**: a run writes nothing but the stream it yields, bookkeeping included, save
  for the spending of the day. Dropping the stream gives a dry run, and committing it in order keeps the store
  consistent wherever the run was cut short, as nothing in it ever claims what an earlier delta did not state.

Pairing a scanned item with what is stored under its key gives every case a run has to decide but the last, which
shows only once the scan is over. Each of the goals below governs one or more of the cases, as the pipeline states.

| Scanned                 | Stored  | Outcome                                                        |
|-------------------------|---------|----------------------------------------------------------------|
| available               | absent  | new: completed and stated                                      |
| available, same digest  | present | current: nothing to do                                         |
| available, other digest | present | changed: completed again, unless goals 2 and 3 say otherwise   |
| unavailable             | present | kept as it stands, with nothing written                        |
| unavailable             | absent  | nothing to state, tried again on the next run                  |
| absent                  | present | gone: retracted, unless goal 5 says the scan cannot be trusted |

# Open Points

- **Statuses**: whether available and unavailable are enough, or a source may also state that an item is unchanged
  without serving it, as a conditional request does. Each further status adds a row to the cases and to every test.
- **Kept copies**: goals 2 and 3 need the content an item was last completed from, which is kept today for pages only.
	Whether source records keep theirs, and whether copies load with the stored set or are fetched on a changed digest.
- **Successful attempt**: some sinks take a completion as successful when it states a resource, the events sink when it
  yields any payload. The pipeline needs one test, or an option, and either changes how often pages are tried again.
- **Overlapping runs**: two runs of a source on one day share one spending limit through the store, and may both be
	admitted at the same moment. Whether that is acceptable for good has to be stated rather than left as it happens.
- **Spending of the day**: admit enters it in the store as it goes, so that runs of one day share it and a run cut
  short is charged. It is the one write outside the stream. Counting the attempts stored under the day would remove it.
- **Late failures**: content may be loaded only when an item reaches its completion, so that a source stating a digest
  without serving the content is read no further for current items. A load failing there comes after hold let the
  item through: it still counts as an unavailable item, and whether complete or the plug-in says so is open.
- **Prober**: it remembers whether a source has a page and reconciles nothing, so it is no part of this pipeline. It has
  to live beside it without keeping the internals of the support exposed, which is what it costs at present.
- **Names**: stored items are bound to the EC2U base and kept under names chosen for pages, and logs speak of pages and
  extraction. Neutral names mean a migration of the store and a rewording of the guidance, apart from this design.

# Goals

Computation is minimised by deciding as much as possible from an item and what is stored for it, before any model call.

1. **Current items cost a comparison**: an item scanned under the digest it is stored with yields no delta and no
	 model call, so a run over an unchanged source costs the scan, one query and one comparison for each of its items.
2. **A change of the code is no change of the source**: where the way items are read, cleaned or digested changed,
	 the stored digest is brought up to date from the kept copy. Nothing the model completed goes to it again.
3. **Noise is no edit**: an item scanned under a different digest on every run is unstable rather than edited. It
	 is completed at growing intervals, and shown with what differs between two readings, so its reading can be fixed.

Robustness is a matter of never reading a fault as a fact about the source, and of bounding what a fault can cost.

4. **A punctual error touches one item**: an item that is unavailable, or whose completion yielded nothing, is never
	 content, a change or a removal. The first leaves the store untouched, the second is tried at growing intervals.
5. **A degraded scan retracts nothing**: where far more stored items are missing from the scan than a source plausibly
	 drops at once, the scan is taken as broken. The run still states what it read and leaves the missing items alone.
6. **A degraded source spends little**: a source that suddenly looks all new may have only a small share of its items
	 completed in a day, over all the runs of that day. The run commits the rest, then fails for an operator to judge.
7. **An interrupted run loses nothing**: the update recording an attempt follows the deltas of that attempt, so a run
	 cut short never leaves the store claiming what was not stated, and the next run takes up where it was left.

# Pipeline

The support is one sink. A pipe hands it the scan, the task completing an item and the kind of its source, and gets back
a tally of what was committed. Items move as soon as the scan yields them, with the stored set loading beside them.
Only the last stage before the commit waits for the scan to end, so that it holds back nothing but its own work.

Every feed carries items of one type, and the type changes only where a stage changes what is known about every
item going by. There is one item for each key the scan yields. A stage decides what becomes of the items its one
goal concerns: it gives each a verdict, with the changes the verdict calls for, and passes every item on. An item once
decided skips every later stage and never reaches the model. Only the last stage adds items, for keys never scanned.

The run is drawn as a UML activity diagram in [`index.puml`](index.puml). Each step states what it does, and each
flow the type it carries, as written down in [`index.ts`](index.ts). Steps touching the store state what they read
from it in blue and what they write to it in red, and steps logging a warning state what about in amber. The table
below maps the steps to their goals and verdicts, and the notes after it state what the diagram cannot show.

| Stage    | Goal | Decides the items                                       | Verdict               | Yields      |
|----------|------|---------------------------------------------------------|-----------------------|-------------|
| scan     |      |                                                         |                       | `Scanned`   |
| lookup   |      | none: pairs each with its stored item, dropping repeats |                       | `Found`     |
| hold     | 4    | that are unavailable                                    | unavailable           | `Item`      |
| match    | 1    | under the stored digest, last completed with success    | current               | `Item`      |
| rekey    | 2    | whose kept copy reads under the new digest              | rekeyed               | `Item`      |
| pace     | 3    | changing on every run, until their interval ends        | waiting               | `Item`      |
| retry    | 4    | whose last completion failed, until their interval ends | waiting               | `Item`      |
| admit    | 6    | past the spending limit of the day                      | refused               | `Item`      |
| complete |      | none: calls the model on each, keeping what it states   |                       | `Attempted` |
| record   | 7    | all those left, with the attempt after what was stated  | completed, or dropped | `Decided`   |
| trust    | 5    | none: adds one for each stored key the scan never yielded  | retired, or spared | `Decided`   |
| commit   |      | none: writes the changes of every item, in order        |                       | `Tally`     |

The lookup, the completion and the commit serve no goal of their own: they are the frame the eight filters hang on.
The filters come cheapest first and the model after them. Trust comes last, as only a scan drawn to its end can tell
what it never named, and a scan cut short thus retracts nothing. The commit yields a tally of the items by verdict,
and fails the run if any of them was refused, though only once everything else has been written to the store.

- **One piece of state, loaded once**: the lookup and trust share the stored set. The lookup marks each key as it
  goes by, so a second sighting is dropped and trust finds what is left unmarked, with no query of its own.
  Admit takes the count of what is held from the same set. Beyond it, rekey fetches the kept copy of the few items
  reaching it open, and admit reads and enters the spending of the day. No other stage keeps or asks for anything.
- **Warnings name what an operator can act on**: an item changed twice in a row, an item the model stated nothing
  for and a scan too broken to retract from. An unavailable item is warned of by the plug-in that scanned it,
  which alone knows why. An item named again by the scan is no warning, as directories listing one item under several
  sections are common. Neither is a postponed or refused item: the second fails the run by itself, once committed.
- **Deciding is pure**: the verdict of an item, the intervals an item waits, the share a source may spend and the point
  where a scan stops being trusted are functions of an item, a count and a day, tested apart from any store or model.
- **Observation reads the items**: a probe is this pipeline with completions answered empty and the commit dropped,
  comparing the items of two runs. It shows what a deployed run would decide, at no cost and with nothing written.

# Plug-ins

A plug-in covers one kind of source and is written once for all the pipes reading sources of that kind. A pipe then
configures the framework with the plug-in of its source and with what is specific to that source alone.

| Supplied by | What                                                               | Used by the stage |
|-------------|--------------------------------------------------------------------|-------------------|
| pipe        | the list of the items of the source                                | scan              |
| plug-in     | turning a listed item into a scanned one, available or not         | scan              |
| plug-in     | the warning for an unavailable item, with its reason               | scan              |
| plug-in     | the key an item is stored under                                    | lookup            |
| plug-in     | reading a kept copy as items are read now                          | rekey             |
| pipe        | stating the resource of an item, through the model                 | complete          |
| plug-in     | what is kept of the content of an item, along with its record      | record            |
| framework   | every decision, every verdict, the tally and the failure of the run | all the others   |

- **A plug-in decides nothing**: it turns the items of its kind into scanned items and back, and never tells whether
  one is current, changed, due or refused. Web pages are one plug-in, with no verdicts and no tally of their own.
- **A plug-in may supply less**: a kind keeping no copy of its content supplies neither of the last two, and the
  framework then skips rekey for it. A source of that kind loses goal 2 and the difference shown under goal 3.
- **Failures stay with the plug-in**: what makes an item unavailable, and how that is worded, depends on the kind of
  source. The framework only needs the status, so that such an item is never taken as content or as a removal.
