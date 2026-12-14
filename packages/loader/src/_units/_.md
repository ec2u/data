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
- **Pipeline**: an ingestion process harvesting one data source and stating what it finds as leads, whether it reads a
	register, a sheet or, as a discovery agent, a site to navigate
- **Lead**: the record linking a unit to one pipeline and to the fragment it states, with the authority its facts carry;
	its pipeline alone names, writes and deletes it, and a unit exists only while a lead not stated by curation names it

The implementation is a second-generation attempt, to be factored out for other datasets once proven. Pipelines, leads
and pages are incubated in the `@kxta/sync` package, units live under `loader/src/_units`, and neither reuses the shared
loader machinery under `loader/src/_`.

The dataset is maintained unattended, and no one reviews units before publication. Curated sheets play two roles:

- **Unit sheets**: seeds listing the units of some universities today, each retired once other seeds cover those units
- **Institute sheets**: seeds stating which units take part in each EC2U virtual institute, curated by hand for the time
	being, as no other seed states these links; their leads attach to existing units, never propose new ones and never
	keep a unit alive on their own

# Units

- **Patchwork of seeds**: a university's units come from several partial seeds, each scanned on its own
- **Mixed seed kinds**: web pages, APIs and national catalogues all yield leads for one unit model
- **Pageless units**: a unit described only inside a shared page is a lead carrying the facts its seed states
- **Cross-seed identity**: leads naming one unit attach to it, matched on a national identifier where one exists
- **Patchwork of leads**: a unit is composed from partial leads, each fact taken from the most authoritative one
- **Hierarchy from structure**: parent units come from how seeds nest their leads, not from what unit pages say
- **Access policy**: a seed reserving text and data mining stays out of scope until an agreement is in place
- **Slow change**: units change rarely, so scanning an unchanged seed must cost next to nothing

# Processing

One handler runs the whole dataset in two stages over one store of pages, leads and units. Discovery states what the
seeds say as leads; downstream then turns the leads of the units that moved into published units. Each pipeline is
stored with the university whose seed it reads, if any, and the datasets it feeds.

| Stage    | Responsibility                                                        | Runs when                  |
|----------|-----------------------------------------------------------------------|----------------------------|
| Discover | Scan a seed, state a lead for each unit it names, delete leads lost   | every call                 |
| Curate   | Complement the leads of a unit with leads of its own                  | a lead of the unit changed |
| Compose  | Merge the published unit from its leads                               | a lead of the unit changed |
| Reap     | Remove a unit no lead backs any longer, with the leads still attached | a lead of the unit changed |

## Scheduling

Discovery pipelines never run at the same time. Pinning reads the units a university holds and names a new one where
none matches, so two pipelines meeting the same new unit at once would each name it. The store and the model are also
shared by every pipeline, and several scans at once would overload them. The handler therefore runs all pipelines, of
every university, in a single sequence, so pinning needs no lock.

Each call runs every pipeline and cuts work off at its deadline, leaving what is left to the next call; when calls are
made is up to the scheduler. Pipelines are expected to be incremental and quick once the store is primed, which may be
done from a workstation. A pipeline cut off at the deadline loses nothing it committed and retracts nothing, as its scan
never completed. A long-running pipeline, such as a crawler, paces itself across calls from its own progress.

The store keeps what one call hands on to the next on leads and in records of their own, never on units. A scan of a
pipeline is recorded when it starts. As it runs, it counts the leads it created, updated or deleted, and when it ends it
records its time and status. The scans of the last month show how each pipeline went. Each lead records when its content
last changed, and each unit has an item, recording when downstream last started composing it and how many leads it
read. A unit needs attention while one of its leads changed after the start of that composition, or while it has fewer
leads than the composition read.

## Discovery

Discovery is a large collection of specialised pipelines, each reading the seeds it knows. They differ in how they read,
never in how they match: every one of them pins a new lead to its unit through one shared utility, so a unit is named
once, when its first lead proposes it, and every later lead from any seed attaches to it. The pin
[module](tools/pin/index.ts) states what pipelines can expect of it. Units are matched on the identifiers their seeds
state; names, websites and parents only weigh in a score, as one site may describe several units.

Each pipeline owns the lifecycle of its leads. It names each lead from a key of its own, such as a national number or a
page address, rewrites the lead when what the seed states changes, and deletes it once the seed no longer names the
unit. The evidence it acts on is its own business, such as a complete listing or a page that is gone. The handler
counts the leads of every unit it composes, so a deleted lead still leaves its unit due for attention.

### Web Discovery

A web seed is a site to navigate, not a list to read, so its pipeline is a discovery agent with its own machinery:

- **Navigation**: from the seed page, the agent follows links to units within the hosts, paths and depth the seed sets
- **Page roles**: a page may list units, describe one, or hold nothing of interest; only the first two yield leads, and
	the agent remembers the role it gave each page version, so an unchanged page is not judged again
- **Complete crawl**: a crawl is complete only once every page in scope has been visited or was found unchanged, and
	only a complete crawl lets the agent delete the leads it no longer finds on any of the pages in scope

## Curation

Curation adds leads to a unit, one subtask per kind of lead, each redone only when its own inputs change:

- **Extract**: the facts of each page a lead points to, read with the model once per page version
- **Translate**: the English name and description of a unit no seed names in English, translated from the language of
	its university; the lead keeps the local texts beside their translation, so it is redone only when they change, and is
	deleted once a seed states the English texts itself
- **Classify**: classifications made with the model once per version of the leads they read. Broad classifications a
	seed states, such as the scientific domains of a national register, are kept and refined into narrower concepts. Where
	the seed is authoritative, the model chooses only within the branches they name
- **Link**: parents from the parent hints of the leads, pinned like any lead, institutes from the institute sheets and
	heads from the facts; a parent not stored yet is left out until it appears. A seed naming parents by its own keys, as
	a national register does, links them itself through the leads of those parents

## Composition

Composition is the only process merging published units, and it calls no model:

- **Authority**: each fact is taken from the first lead stating it, so a lead taken from an official record prevails
	over the others, and leads of equal authority prevail in the order their pipelines run
- **Language tags**: language maps are merged tag by tag, so a unit named in French by its seed and in English by
	curation publishes both names
- **Completion**: the label is taken from the name, and a unit stated as part of no other unit is attached to its
	university
- **Generated flag**: a unit is flagged as generated when any fact it publishes comes from a lead the model produced
- **Unpublished units**: a unit named in no English, or with no university to attach it to, is left unpublished and
	logged until a later composition completes it
- **Validation**: a unit the shape rejects fails the call, as a rejection condemns every unit merged the same way

## Reaping

The reaper removes a unit, the leads still attached to it and its item as soon as no primary or secondary lead backs it.
The leads of curation and of institute sheets are stated as refined or derived: their facts are composed like any other,
but they never keep a unit alive, so a unit lives as long as a seed proposing units names it.

## Maintenance

No pipeline can tell it matched wrongly, so only an operator sets a wrong match right. Every correction is a change to
leads, recorded as data the pipelines respect, after which the handler settles the units involved:

- **Detach**: a lead pinned to the wrong unit is detached with an exclusion naming that unit, which only an operator
	writes and the pin respects, so the next scan pins the lead elsewhere rather than repeating the mistake
- **Merge**: two units that turn out to be one are merged by moving the leads of one onto the other; the name of the
	absorbed unit stays as an alias of the surviving one, so institute sheets and outside links keep resolving
- **Split**: a unit that turns out to be two is split by detaching the leads of the second unit, each with an exclusion
	naming the first, so that the next scan of their pipelines pins them apart and names the second anew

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

- **Stable identity**: a lead is named from what its seed lists, never from what a page says about itself
- **Stable reading**: an unchanged page reads the same on every fetch, with whatever varies per request cleaned away
- **Change-only extraction**: an unchanged lead costs no model call, so a second scan extracts nothing
- **Once per scan**: a lead the seeds list several times is fetched and extracted once
- **Code changes are free**: changing how pages are cleaned or keyed re-keys reader records without re-extracting
- **Restartable**: each lead commits on its own, so an interrupted scan loses nothing and the next one carries on
- **Overlap-safe**: two scans drawing the same work waste effort and corrupt nothing
- **Failures are not absence**: a seed that fails to answer changes nothing and drops nothing
- **Evidenced removal**: a pipeline drops a lead only on evidence of its own, and a unit goes once no lead backs it
- **Broken-scan guard**: a scan listing too few of the leads its seed stated drops nothing
- **Bounded cost**: only a small daily share of a stored seed's leads is extracted, unless an operator lifts the cap
- **Capped model calls**: every call bounds its output, so a looping answer never runs to the model limit
- **Observable**: every scan accounts for what it read, skipped, extracted and dropped
