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
- **Report**: the record linking a unit to one producer and to the fragment it states, with the authority its facts
	carry; the producer names the report from a key of its own and is the only one to write and delete it
- **Lead**: the report a discovery agent states for one unit, with its URL or record key, the facts its seed gives and
	the parent it hints at; a unit exists only as long as some lead names it

The implementation is a second-generation attempt, to be factored out for other datasets once proven. It lives entirely
under `units/` and reuses none of the shared loader machinery under `loader/src/_`.

The pipeline runs unattended: nobody edits or reviews units before they are published. Curated sheets play two roles:

- **Unit sheets**: seeds listing the units of some universities today, each retired once other seeds cover those units
- **Institute sheets**: seeds stating which units take part in each EC2U virtual institute, curated by hand for the time
	being, as no other seed states these links; their leads attach to existing units, never propose new ones and never
	keep a unit alive on their own

# Open Points

- **Wrong matches**: how a lead attached to the wrong unit, or two units that turn out to be one, are set right while
	unit names stay stable for the institute sheets
- **Submitted pages**: users might submit unit pages, each feeding a lead as one more seed
- **Person identity**: a fragment links its heads as person identifiers derived from the university and the name, so the
  name itself is lost and composition cannot state the person it links; homonyms within a university collapse into one
  person, and a name spelled differently by two seeds splits one person in two

# Units

- **Patchwork of seeds**: a university's units come from several partial seeds, each scanned on its own
- **Mixed seed kinds**: web pages, APIs and national catalogues all yield leads for one unit model
- **Pageless units**: a unit described only inside a shared page is a lead carrying the facts its seed states
- **Cross-seed identity**: leads naming one unit attach to one unit, matched on a national identifier where there is one
- **Patchwork of reports**: a unit is composed from partial reports, each fact taken from the report of highest
	authority
- **Hierarchy from structure**: parent units come from how seeds nest their leads, not from what unit pages say
- **Access policy**: a seed reserving text and data mining stays out of scope until an agreement is in place
- **Slow cadence**: units change rarely, so seeds are scanned as seldom as their changes call for

# Agents

Agents share one store of pages, reports and units and work on it independently, each on its own schedule. No agent
waits for another or hands work on: each picks up what the store shows is due for it, so a change to one agent reruns it
alone.

| Agent     | Responsibility                                                           | Runs when                    |
|-----------|--------------------------------------------------------------------------|------------------------------|
| Discover  | Scan a seed, state a lead for each unit it names, drop leads it lost     | the seed is due              |
| Reconcile | Name the unit a new lead belongs to, an existing one or a new one        | a discovery agent asks       |
| Retrieve  | Hand out a page, fetching it only when the kept copy is too old          | an agent asks for a page     |
| Curate    | Complement the reports of a unit with reports of its own                 | its inputs or prompts move   |
| Compose   | Build the published unit from its reports                                | any of its reports changes   |
| Reap      | Remove a unit no lead backs any longer, with the reports still attached  | a lead is dropped            |

Discovery is a large collection of specialised agents, each reading the seeds it knows. They differ in how they read,
never in how they match: every one of them asks the one shared reconciler which unit a new lead belongs to, so a unit is
named once, when its first lead proposes it, and every later lead from any seed attaches to it. The reconciler
[module](../_units/tools/pin/index.ts) states what discovery agents can expect of it, and how it matches leads within
its implementation.

The discovery agents of one university never run at the same time. Reconciliation reads the units the university holds
and names a new one where none matches, so two agents meeting the same new unit at once would each name it. A task queue
for each university, dispatching one run at a time, serialises them, and the reconciler takes no lock of its own.

Each agent owns the lifecycle of its leads. It names each lead from a key of its own, such as a national number or a
page address, rewrites the lead when what the seed states changes, and deletes it once the seed no longer names the
unit. The evidence it acts on is its own business, such as a complete listing or a page that is gone.

## Web Discovery

A web seed is a site to navigate rather than a list to read, so its agent carries machinery of its own:

- **Navigation**: from the seed page, the agent follows the links that lead towards units, within the scope the seed
	sets on hosts, paths and depth
- **Page roles**: a page may list units, describe one, or hold nothing of interest; only the first two yield leads, and
	the agent remembers the role it gave each page version, so an unchanged page is not judged again
- **Complete crawl**: a crawl is complete only once every page in scope has been visited or was found unchanged, and
	only a complete crawl lets the agent drop the leads it no longer finds on any of the pages in scope

## Curation

Curation adds reports to a unit, one subtask per kind of report, each rerun only when its own inputs change:

- **Extract**: the facts of each page a lead points to, read with the model once per page version
- **Enrich**: translations and classifications, made with the model once per version of the reports they read. Broad
	classifications a seed states, such as the scientific domains of a national register, are kept and refined into
	narrower concepts. Where the seed is authoritative, the model chooses only within the branches they name
- **Link**: parents from the parent hints of the leads, matched by the reconciler like any lead, institutes from the
	institute sheets and heads from the facts; a parent not stored yet is left out until it appears

## Composition

Composition is the only process building published units, and it calls no model:

- **Authority**: each fact is taken from the report of highest authority stating it, with its provenance kept
- **Generated flag**: a unit is flagged as generated when any fact it publishes comes from a report the model produced
- **Validation**: a unit the shape rejects is left as it was last published, and the rejection is logged

## Reaping

The reaper removes a unit as soon as no primary or secondary report backs it, together with the reports still attached
to it. Reports from curation and the leads of institute sheets are stated as derived: their facts are composed like any
other, but they never keep a unit alive, so a unit lives as long as a seed proposing units names it.

# Pages

Pages are shared by every agent that reads the web, so they live in the shared store, apart from any agent. A page is
known by its URL and takes care of itself:

- **Content**: the source as received, and its main content, with request noise removed
- **State**: when it was last checked and with what outcome, when it was last fetched, and when its content last
	changed; callers back off from these, waiting longer on a page failing for long or stable for long
- **Lifecycle**: a page is re-keyed from its copy when cleaning changes, never fetched again for it

Agents ask the retriever for a page, stating how fresh a copy they need, and get its current version: the retriever
fetches it only when the kept copy is older than that. Two agents reading the same page share one fetch and one copy,
and what an agent concludes from a page is recorded against a digest of its content, so no work is done twice on an
unchanged page.

# Features

- **Stable identity**: a lead is named from what its seed lists, never from what a page says about itself
- **Stable reading**: an unchanged page reads the same on every fetch, with whatever varies per request cleaned away
- **Change-only extraction**: an unchanged lead costs no model call, so a run right after another extracts nothing
- **Once per run**: a lead the seeds list several times is fetched and extracted once
- **Code changes are free**: changing how pages are cleaned or keyed re-keys stored pages without re-extracting
- **Restartable**: each lead commits on its own, so an interrupted run loses nothing and the next one carries on
- **Overlap-safe**: two runs drawing the same work waste effort and corrupt nothing
- **Failures are not absence**: a seed that fails to answer changes nothing and drops nothing
- **Evidenced removal**: an agent drops a lead only on evidence of its own, and a unit goes once no lead backs it
- **Broken-scan guard**: a scan listing too few of the leads its seed stated drops nothing
- **Bounded cost**: a held seed has only a small daily share of its leads extracted, unless an operator lifts it
- **Capped model calls**: every call bounds its output, so a looping answer never runs to the model limit
- **Observable**: every run accounts for what it read, skipped, extracted and dropped
