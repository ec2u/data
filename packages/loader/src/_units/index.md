---
title: Research Units
summary: Critical features of the research units pipeline
description: What the units pipeline must guarantee, and where units part from crawled datasets such as events.
---

Units are not events. No university publishes one complete catalogue of its units: each unit has to be pieced together
from several partial sources, including listings, unit pages, catalogues, APIs and sheets. A unit may have no page of
its own or several, and it changes rarely. The [directory survey](https://ec2u.atlassian.net/wiki/x/AQA1PQ) records the
seeds of each university.

- **Seed**: a well-known entry point a scan starts from, such as a directory page, an API, a catalogue or a sheet
- **Fragment**: a partial unit as one data source describes it, such as the facts a seed lists, those extracted from a
	page, a translation, a classification or a set of links; kept as JSON, never as linked data, and checked against the
	unit shape only once composed
- **Pipe**: an ingestion pipeline harvesting one data source and stating what it finds as reports, whether it reads a
	register, a sheet or, as a discovery agent, a site to navigate
- **Report**: the record linking a unit to one pipeline and to the fragment it states, with the authority its facts
  carry, as an intelligence report carries the grading of its source; the pipeline names the report from a key of its
  own and is the only one to write and delete it; a unit exists only while a primary or secondary report names it

The implementation is a second-generation attempt, to be factored out for other datasets once proven. Pipelines, reports
and pages are incubated in the `@kxta/sync` package, units live under `loader/src/_units`, and neither reuses the shared
loader machinery under `loader/src/_`.

The pipeline runs unattended: nobody edits or reviews units before they are published. Curated sheets play two roles:

- **Unit sheets**: seeds listing the units of some universities today, each retired once other seeds cover those units
- **Institute sheets**: seeds stating which units take part in each EC2U virtual institute, curated by hand for the time
	being, as no other seed states these links; their reports attach to existing units, never propose new ones and never
	keep a unit alive on their own

# Units

- **Patchwork of seeds**: a university's units come from several partial seeds, each scanned on its own
- **Mixed seed kinds**: web pages, APIs and national catalogues all yield reports for one unit model
- **Pageless units**: a unit described only inside a shared page is a report carrying the facts its seed states
- **Cross-seed identity**: reports naming one unit attach to it, matched on a national identifier where one exists
- **Patchwork of reports**: a unit is composed from partial reports, each fact taken from the most authoritative one
- **Hierarchy from structure**: parent units come from how seeds nest their reports, not from what unit pages say
- **Access policy**: a seed reserving text and data mining stays out of scope until an agreement is in place
- **Slow cadence**: units change rarely, so seeds are scanned as seldom as their changes call for

# Processing

One handler runs the whole dataset, in two stages over one store of pages, reports and units. Discovery states what the
seeds say as reports; downstream turns the reports of the units that moved into published units, with no scan of the
store to find them.

| Stage    | Responsibility                                                            | Runs when                    |
|----------|---------------------------------------------------------------------------|------------------------------|
| Discover | Scan a seed, state a report for each unit it names, delete reports lost   | the pipeline is due          |
| Curate   | Complement the reports of a unit with reports of its own                  | a report of the unit changed |
| Compose  | Build the published unit from its reports                                 | a report of the unit changed |
| Reap     | Remove a unit no report backs any longer, with the reports still attached | a report of the unit changed |

## Scheduling

Discovery pipelines never run at the same time. Pinning reads the units a university holds and names a new one where
none matches, so two pipelines meeting the same new unit at once would each name it. The store and the model are also
shared by every pipeline, and several executions at once would overload them. The handler therefore runs all pipelines,
of every university, in a single sequence, so pinning needs no lock.

The handler staggers the work itself: the scheduler calls it often, each call starts only the pipelines due by their own
cadence and cuts work off at its deadline, and what is left waits for the next call. Pipelines are expected to be
incremental and quick once the store is primed, priming included from a workstation, so a pipeline cut off loses nothing
it committed and retracts nothing, its scan never having completed; a long-running pipeline, such as a crawler, paces
itself across calls from its own progress.

The store keeps what a call must hand on to the next one in records of their own, each with a single writer, and never
on reports or units. Each execution of a pipeline is recorded as it starts, links the units whose reports it created,
updated or deleted as it goes, and is completed with its time and status as it ends; the latest settles when the
pipeline is next due, and the executions of the last month show how it went. Each unit has a build, recording when
downstream last started building it, so a unit needs attention while an execution started after its build links it.

## Discovery

Discovery is a large collection of specialised pipelines, each reading the seeds it knows. They differ in how they read,
never in how they match: every one of them pins a new report to its unit through one shared utility, so a unit is named
once, when its first report proposes it, and every later report from any seed attaches to it. The pin
[module](tools/pin/index.ts) states what pipelines can expect of it. Units are matched on the identifiers their seeds
state; names, websites and parents only weigh in a score, as one site may describe several units.

Each pipeline owns the lifecycle of its reports. It names each report from a key of its own, such as a national number
or a page address, rewrites the report when what the seed states changes, and deletes it once the seed no longer names
the unit. The evidence it acts on is its own business, such as a complete listing or a page that is gone. Every change
it makes is handed on to the handler, which links its unit on the execution, so a deleted report still leaves its unit
due for attention.

### Web Discovery

A web seed is a site to navigate rather than a list to read, so its pipeline is a discovery agent carrying machinery of
its own:

- **Navigation**: from the seed page, the agent follows the links pointing towards units, within the scope the seed sets
  on hosts, paths and depth
- **Page roles**: a page may list units, describe one, or hold nothing of interest; only the first two yield reports,
  and the agent remembers the role it gave each page version, so an unchanged page is not judged again
- **Complete crawl**: a crawl is complete only once every page in scope has been visited or was found unchanged, and
	only a complete crawl lets the agent delete the reports it no longer finds on any of the pages in scope

## Curation

Curation adds reports to a unit, one subtask per kind of report, each redone only when its own inputs change:

- **Extract**: the facts of each page a report points to, read with the model once per page version
- **Enrich**: translations and classifications, made with the model once per version of the reports they read. Broad
	classifications a seed states, such as the scientific domains of a national register, are kept and refined into
	narrower concepts. Where the seed is authoritative, the model chooses only within the branches they name
- **Link**: parents from the parent hints of the reports, pinned like any report, institutes from the institute sheets
  and heads from the facts; a parent not stored yet is left out until it appears. A seed naming parents by its own keys,
  as a national register does, links them itself through the reports of those parents

## Composition

Composition is the only process building published units, and it calls no model:

- **Authority**: each fact is taken from the report of highest authority stating it, with its provenance kept
- **Generated flag**: a unit is flagged as generated when any fact it publishes comes from a report the model produced
- **Validation**: a unit the shape rejects is left as it was last published, and the rejection is logged

## Reaping

The reaper removes a unit as soon as no primary or secondary report backs it, together with the reports still attached
to it. The reports of curation and of institute sheets are stated as derived: their facts are composed like any other,
but they never keep a unit alive, so a unit lives as long as a seed proposing units names it.

## Maintenance

No pipeline can tell it matched wrongly, so a wrong match is set right by an operator, never by the pipeline itself.
Every correction is a change to reports, recorded as data the pipelines respect, and the handler then settles the units
involved like any others:

- **Detach**: a report pinned to the wrong unit is detached with an exclusion naming that unit, which only an operator
	writes and the pin respects, so the next execution pins the report elsewhere rather than repeating the mistake
- **Merge**: two units that turn out to be one are merged by moving the reports of one onto the other; the name of the
	absorbed unit stays as an alias of the surviving one, so institute sheets and outside links keep resolving
- **Split**: a unit that turns out to be two is split by detaching the reports of the second unit, each with an
	exclusion naming the first, so that the next execution of their pipelines pins them apart and names the second anew

# Pages

Pages are shared by every pipeline that reads the web, so they live in the shared store, apart from any of them. A page
is known by its URL and takes care of itself:

- **Snapshot**: the HTML as last served, kept while the page fails
- **State**: when it was last checked and with what outcome, when it was last fetched, and when its snapshot last
	changed; callers back off from these, waiting longer on a page failing for long or stable for long

Pipelines read pages through one shared retrieval utility, stating how fresh a copy they need, and get its current
version: a page is fetched only when the kept copy is older than that. Two pipelines reading the same page share one
fetch and one snapshot. What counts as content and as noise depends on the reader, so each pipeline cleans the snapshot
itself and records what it concludes against a digest of its own reading: an unchanged page costs no work twice, and a
change in cleaning re-keys those records from the kept snapshot rather than fetching the page again.

# Features

- **Stable identity**: a report is named from what its seed lists, never from what a page says about itself
- **Stable reading**: an unchanged page reads the same on every fetch, with whatever varies per request cleaned away
- **Change-only extraction**: an unchanged report costs no model call, so a second execution extracts nothing
- **Once per execution**: a report the seeds list several times is fetched and extracted once
- **Code changes are free**: changing how pages are cleaned or keyed re-keys reader records without re-extracting
- **Restartable**: each report commits on its own, so an interrupted execution loses nothing and the next one carries on
- **Overlap-safe**: two executions drawing the same work waste effort and corrupt nothing
- **Failures are not absence**: a seed that fails to answer changes nothing and drops nothing
- **Evidenced removal**: a pipeline drops a report only on evidence of its own, and a unit goes once no report backs it
- **Broken-scan guard**: a scan listing too few of the reports its seed stated drops nothing
- **Bounded cost**: a held seed has only a small daily share of its reports extracted, unless an operator lifts it
- **Capped model calls**: every call bounds its output, so a looping answer never runs to the model limit
- **Observable**: every execution accounts for what it read, skipped, extracted and dropped
