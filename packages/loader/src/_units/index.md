---
title: Research Units
summary: Critical features of the research units pipeline
description: What the units pipeline must guarantee, and where units part from crawled datasets such as events.
---

No university publishes one complete catalogue of its units: each unit is pieced together from partial sources,
including listings, unit pages, catalogues, APIs and sheets. A unit may have no page of its own or several, and it
changes rarely. The [directory survey](https://ec2u.atlassian.net/wiki/x/AQA1PQ) records the seeds of each university.

- **Seed**: a well-known entry point a scan starts from, such as a directory page, an API, a catalogue or a sheet
- **Fragment**: a partial unit as one data source describes it, such as the facts a seed lists, those extracted from a
	page, a translation, a classification or a set of links; kept as JSON, never as linked data, and checked against the
	unit shape only once composed
- **Pipeline**: an ingestion process harvesting one data source and stating what it finds as reports, whether it reads a
	register, a sheet or, as a discovery agent, a site to navigate
- **Report**: the record linking a unit to one pipeline and to the fragment it states, with the authority its facts
	carry, as an intelligence report carries the grading of its source; the pipeline names the report from a key of its
	own and is the only one to write and delete it; a unit exists only while a primary or secondary report names it

The implementation is a second-generation attempt, to be factored out for other datasets once proven. Pipelines, reports
and pages are incubated in the `@kxta/sync` package, units live under `loader/src/_units`, and neither reuses the shared
loader machinery under `loader/src/_`.

The dataset is maintained unattended, and no one reviews units before publication. Curated sheets play two roles:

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
- **Slow change**: units change rarely, so scanning an unchanged seed must cost next to nothing

# Processing

One handler runs the whole dataset in two stages over one store of pages, reports and units. Discovery states what the
seeds say as reports; downstream then turns the reports of the units that moved into published units. Each pipeline is
stored with the university whose seed it reads, if any, and the datasets it feeds.

| Stage    | Responsibility                                                            | Runs when                    |
|----------|---------------------------------------------------------------------------|------------------------------|
| Discover | Scan a seed, state a report for each unit it names, delete reports lost   | every call                   |
| Curate   | Complement the reports of a unit with reports of its own                  | a report of the unit changed |
| Compose  | Build the published unit from its reports                                 | a report of the unit changed |
| Reap     | Remove a unit no report backs any longer, with the reports still attached | a report of the unit changed |

## Scheduling

Discovery pipelines never run at the same time. Pinning reads the units a university holds and names a new one where
none matches, so two pipelines meeting the same new unit at once would each name it. The store and the model are also
shared by every pipeline, and several executions at once would overload them. The handler therefore runs all pipelines,
of every university, in a single sequence, so pinning needs no lock.

Each call runs every pipeline and cuts work off at its deadline, leaving what is left to the next call; when calls are
made is up to the scheduler. Pipelines are expected to be incremental and quick once the store is primed, which may be
done from a workstation. A pipeline cut off at the deadline loses nothing it committed and retracts nothing, as its scan
never completed. A long-running pipeline, such as a crawler, paces itself across calls from its own progress.

The store keeps what one call hands on to the next in records of their own, never on reports or units, and each record
has a single writer. An execution of a pipeline is recorded when it starts. As it runs, it links the units whose reports
it created, updated or deleted, and when it ends it records its time and status. The executions of the last month show
how each pipeline went. Each unit has a build, recording when downstream last started building it, and a unit needs
attention while an execution started after its build links it.

## Discovery

Discovery is a large collection of specialised pipelines, each reading the seeds it knows. They differ in how they read,
never in how they match: every one of them pins a new report to its unit through one shared utility, so a unit is named
once, when its first report proposes it, and every later report from any seed attaches to it. The pin
[module](tools/pin/index.ts) states what pipelines can expect of it. Units are matched on the identifiers their seeds
state; names, websites and parents only weigh in a score, as one site may describe several units.

Each pipeline owns the lifecycle of its reports. It names each report from a key of its own, such as a national number
or a page address, rewrites the report when what the seed states changes, and deletes it once the seed no longer names
the unit. The evidence it acts on is its own business, such as a complete listing or a page that is gone. The handler
records the unit of every change on the execution, so a deleted report still leaves its unit due for attention.

### Web Discovery

A web seed is a site to navigate, not a list to read, so its pipeline is a discovery agent with its own machinery:

- **Navigation**: from the seed page, the agent follows links to units within the hosts, paths and depth the seed sets
- **Page roles**: a page may list units, describe one, or hold nothing of interest; only the first two yield reports,
	and the agent remembers the role it gave each page version, so an unchanged page is not judged again
- **Complete crawl**: a crawl is complete only once every page in scope has been visited or was found unchanged, and
	only a complete crawl lets the agent delete the reports it no longer finds on any of the pages in scope

## Curation

Curation adds reports to a unit, one subtask per kind of report, each redone only when its own inputs change:

- **Extract**: the facts of each page a report points to, read with the model once per page version
- **Translate**: the English name and description of a unit no seed names in English, translated from the language of
	its university; the report keeps the local texts beside their translation, so it is redone only when they change, and
	is deleted once a seed states the English texts itself
- **Classify**: classifications made with the model once per version of the reports they read. Broad classifications a
	seed states, such as the scientific domains of a national register, are kept and refined into narrower concepts. Where
	the seed is authoritative, the model chooses only within the branches they name
- **Link**: parents from the parent hints of the reports, pinned like any report, institutes from the institute sheets
	and heads from the facts; a parent not stored yet is left out until it appears. A seed naming parents by its own keys,
	as a national register does, links them itself through the reports of those parents

## Composition

Composition is the only process building published units, and it calls no model:

- **Authority**: each fact is taken from the report of highest authority stating it, and reports of equal authority
	prevail in the order their pipelines run
- **Language tags**: language maps are merged tag by tag, so a unit named in French by its seed and in English by
	curation publishes both names
- **Completion**: the label is taken from the name, and a unit stated as part of no other unit is attached to its
	university
- **Generated flag**: a unit is flagged as generated when any fact it publishes comes from a report the model produced
- **Unpublished units**: a unit named in no English, or with no university to attach it to, is left unpublished and
	logged until a later build completes it
- **Validation**: a unit the shape rejects fails the call, as a rejection condemns every unit built the same way

## Reaping

The reaper removes a unit as soon as no primary or secondary report backs it, together with the reports still attached
to it. The reports of curation and of institute sheets are stated as derived: their facts are composed like any other,
but they never keep a unit alive, so a unit lives as long as a seed proposing units names it.

## Maintenance

No pipeline can tell it matched wrongly, so only an operator sets a wrong match right. Every correction is a change to
reports, recorded as data the pipelines respect, after which the handler settles the units involved:

- **Detach**: a report pinned to the wrong unit is detached with an exclusion naming that unit, which only an operator
	writes and the pin respects, so the next execution pins the report elsewhere rather than repeating the mistake
- **Merge**: two units that turn out to be one are merged by moving the reports of one onto the other; the name of the
	absorbed unit stays as an alias of the surviving one, so institute sheets and outside links keep resolving
- **Split**: a unit that turns out to be two is split by detaching the reports of the second unit, each with an
	exclusion naming the first, so that the next execution of their pipelines pins them apart and names the second anew

# Pages

Pages are shared by every pipeline that reads the web, so they live in the shared store, apart from any of them. A page
is identified by its URL and records its own state:

- **Snapshot**: the HTML as last served, kept while the page fails
- **State**: when it was last checked and with what outcome, when it was last fetched, and when its snapshot last
	changed; callers back off from these, waiting longer on a page failing for long or stable for long

Pipelines read pages through one shared retrieval utility, stating how fresh a copy they need, and get its current
version: a page is fetched only when the kept copy is older than that. Two pipelines reading the same page share one
fetch and one snapshot. What counts as content and as noise depends on the reader, so each pipeline cleans the snapshot
itself and records its conclusions against a digest of its own reading. An unchanged page costs no work twice, and a
change in cleaning re-keys those records from the kept snapshot without fetching the page again.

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
- **Bounded cost**: only a small daily share of a stored seed's reports is extracted, unless an operator lifts the cap
- **Capped model calls**: every call bounds its output, so a looping answer never runs to the model limit
- **Observable**: every execution accounts for what it read, skipped, extracted and dropped
