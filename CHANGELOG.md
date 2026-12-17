# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased](https://github.com/ec2u/data/commits/edge)

### Added

- Integration notes for the taxonomy pipes (`documents`, `euroscivoc`, `events`, `isced-2011`, `isced-f-2013`,
	`organizations`, `stakeholders`) and for the `wikidata` university pipe, recording the sources each one depends on
- `/resources/` endpoint listing the resources published in issued datasets, queried like any stored collection
- University pages list the datasets holding resources of the university in the order of the home page, each with its
	resource count and linked to the dataset catalogue filtered on the university
- Catalogue pages for units, programs, courses, documents and events are filtered by the criteria their address carries,
  and count matches rather than items while filtered
- Catalogue pages for datasets, universities, units, programs, courses, documents, events and taxonomies offer a name
	or title search and the facets of the legacy client through shared facet widgets, with a reset clearing all filters
- Datasets are introduced at an address of their own under their catalogue, as `/universities/~`, with description,
	publisher, license and dates, linked from the info icon on the catalogue and on the pages of its resources
- Dataset introductions are headed by the dataset title and document its data model for each entry shape, outlined in
	the sidebar: the endpoint serving it, the shapes it extends and the properties referring to it, followed by a table of
  the properties it declares, with shapes linked to the introductions documenting them

- A probe command reads a pipe twice from a workstation, minutes apart, calling no model and writing nothing, and lists
  the pages and entries reading differently between the two reads, from the copy the deployed loader kept and from the
  last probe, each page with the lines that differ, so the cleaning of a source is settled before it is deployed
- Unit pages show the unit type in the terms of its own university, beside the EC2U type, as the source states it in
  each language; partner sheets state it in the `Type (English)` and `Type (Local)` columns, a bare `Type` column still
  read as the English one
- Units include the faculties of Iași, Turku and Umeå, typed with a new Faculty unit type kept apart from School, which
  now covers divisions devoted to one professional field; the units of Iași and Turku stand under their faculty
- Federative research bodies are typed with a new Federation unit type, kept apart from research networks and areas:
  the federative structures of Poitiers and the Institute of Interdisciplinary Research of Iași, with its member units
- Events, documents, units, programs, courses, taxonomy concepts and universities state when they were last harvested
  from their source, as a UTC timestamp in the `harvested` property every resource now declares

### Changed

- Every resource may carry the fingerprint of the content it was stated from at its latest harvest, stored as
	`ec2u:fingerprint` in place of the `ec2u:digest` units, offerings, documents and concepts each declared on their own;
	queries naming the old property must move
- Taxonomy entries are typed as `ec2u:Concept` rather than `ec2u:Topic` and shown as concepts throughout, since several
	taxonomies classify resources by level, audience or type rather than by topic; queries naming the old class must move
- Shapes served by the API endpoints declare the identifier pattern of their resources, and every property they state
	carries a definition, recovered from the dataset and vocabulary docs pages where they gave one
- Dataset and vocabulary docs pages state the types, cardinalities, definitions and properties the shapes declare
- Names and labels hold to a single line of text and descriptions to Markdown; the loader folds names its sources lay
	across lines or pad with stray spaces into one evenly spaced line before storing them, leaving keys and identifiers
	as they were
- API docs state the constraints localised text is held to, from length bounds and patterns to the languages it must
	cover, in the schema and in the properties table alike
- Views show values formatted for the reader: durations, credits, counts, years and dates localised, event days and
	times at the event's location, and language tags, course terms, attendance modes and event statuses by name
- Detail views follow the layout of the legacy client: long descriptions rendered as Markdown, labelled blocks for
	credentials, links and sections, and catalogue links filtered on the university and the value shown
- Universities are named by their short name, as `Coimbra`, in views, catalogue cards and facets; the `University`
	shape requires the short name as `skos:altLabel`
- The sidebar takes the width of the legacy hub sidebar
- Event pages credit the image in a caption under it, in place of an `Image Credits` entry among the event details
- Event pages set the location one part per line, the venue text split at its commas, so long addresses are not clipped
- The clear control of catalogue name searches matches the one in facet headers: a smaller glyph in a round hover fill
	kept clear of the field border
- Detail pages set their title, labelled blocks and sections evenly apart, each label a step clear of its content
- About and dataset docs pages render their Markdown in place of the raw text, titled by a trail from the section to the
  page title and outlined by a table of contents in the sidebar, as in the legacy client
- Detail pages list links, credentials and concept trees in a property panel below the description, each label beside
	its values and several values one per line, leaving labelled blocks to the Markdown sections
- Catalogue facets other than the university one open compact, and links across the hub take their strong look from the
  shared page style rather than from each view
- Taxonomy pages gather the concept count, version and dates in a single sidebar panel
- Catalogues return to the top of their results whenever their filters change, so readers never land halfway down a
  list they have not read
- Catalogue cards tag their university in the neutral look of every other tag, dropping the partner brand colours
- Event summaries run to 250–300 characters, filling the three lines catalogue cards show of them without being clipped;
	events extracted before the change keep their shorter summaries until their source page changes

- Shape definitions, vocabularies and dataset metadata moved from `@ec2u/data-loader` to `@ec2u/data-shared`, so that
	endpoints and clients state a resource without pulling in the ingestion machinery; the topic retrieval and embedding
	operations stay with the loader
- Workspace packages declare the dependencies they import, in place of a single dependency set on the workspace root
- Test projects are discovered from `packages/*`, each package stating its own resolution conditions and typecheck
	configuration
- SPARQL queries and store steps come from the released `@grafctory/data-sparql` and `@grafctory/data-store` packages,
	replacing the copies incubated in `@grafctory/work`, which no longer carries them or their dependencies
- Upgrade `@grafctory/blue` to `^0.16.0`, `@grafctory/qest` to `^0.15.0`, `@grafctory/clay*` to `^0.5.0`,
  `@grafctory/gate` and `@grafctory/keep*` to `^0.15.0`, `@grafctory/data-*` to `^0.16.0`, `@grafctory/gear*`,
  `@grafctory/llms*` and `@grafctory/mime-*` to `^0.6.0` and `@grafctory/tile*` to `^0.11.0`, each installed as a
  single copy shared by the client, the server and the loader, so that shapes, stores and views all validate against
  the same definitions
- Framework packages come from the `@grafctory` scope, where the `@metreeca` packages moved under the same versions;
	local development links the checkouts held under `~/Metreeca/Grafctory`
- Catalogue addresses carry their filters in plain form, without quoting, so shared links read as they are typed;
  addresses bookmarked or shared earlier keep opening the same filtered catalogue
- The development environment is named `edge` in place of `yard`, across its branch, its default environment and the
  cloud and GraphDB resources bound to it
- Services read their environment from `DATA_ENVIRONMENT` in place of `PIPE_ENVIRONMENT` and run on Cloud Run, one
	service per environment and role, each bound only to the resources of its own environment
- Data endpoints accept cross-origin requests, so browser applications on other sites can query the hub directly
- Model calls of the loader are labelled with the pipe issuing them and the origin and environment of the run, so
	billing and usage reports split model costs by pipe and tell cloud runs from local ones on every environment
- Loader runs on Cloud Run fetch source pages uncached, sparing instance memory; local runs keep pages on disk to
	replay them across reruns without reaching the sources again
- Every model call of the loader caps its output, so runaway reasoning fails its entry rather than run up the bill
- Event pages the model fails to extract are tried again after as many days as the failure has lasted, from one to
	thirty, rather than on every run; pages record the days of their last extraction attempt and of their last success
- Shapes require an English entry in every localised name and text a resource states, alternative and hidden concept
	labels aside, so a pipe storing one without English fails its run instead of leaving English readers with nothing
- Loader reads of event, unit and offering pages are told why a request yielded no page, whether the source no longer
	has it or failed to answer, instead of seeing nothing; an error page is never read as content, a change or an absence
- Page records are private bookkeeping of the loader, no longer a dataset of resources: the `Pages` and `Page` shapes
	leave `@ec2u/data-shared`, and new records state no label and no dataset
- A source extracts with the model at most the larger of 10 entries and 10% of its stored entries a day, each logged as
	it is admitted or left out; a run going over commits the rest and then fails, and calling its endpoint with
	`allowance=lifted` lifts the limit for that run alone
- The loader remembers every event, unit and offering page it reads, keeping a compressed copy as received: a page
	changing on every read is reported with what changed and waits between 1 and 30 days from its third change in a row,
	a change in how pages are cleaned re-keys stored pages without extracting them again, failed requests are recorded,
	and each run logs how many pages it read, skipped, re-keyed, left waiting, extracted and dropped
- The loader remembers every unit, offering and document it reads from source records as well: an entry dropped on
	the way to the store is named in the log and no longer completed with the model again on every run
- A page or entry that yields nothing waits 1, 2, 4 and up to 30 days, doubling with each failure in a row, before it
	is tried again; one that never succeeded no longer waits a month after its first failure

### Removed

- The Java harvesters, server and React UI deployed to App Engine, superseded by the pipe loader, server and client; the
  last Java state stays reachable at the `java-legacy` tag for reference and for backports to `main` and `next`
- Dataset metadata links (`rdfs:isDefinedBy`) to the dataset docs pages, superseded by the dataset introductions

### Fixed

- Units are typed only with the university unit types of the organisation taxonomy, never as an organisation such as
  an association or a university: the unit classifier is offered the unit type branch alone
- An event page whose event the published event shape rejects is tried again on a later run, rather than recorded as
  extracted with no event stored until the page changes; the page record is written after the event it states, so a
  run cut short never records a page as extracted without its event
- Coimbra events held more than once are no longer extracted again whenever the site lists their sessions in another
  order: event pages of the Coimbra agenda are read with the sessions of an event in one order
- The difference stated for a page reading differently, by the alert on unstable pages and by the probe, is no longer
  empty when the readings hold the same lines in another order or a line a different number of times: repeated lines
  count once for each occurrence, and lines found at different places are listed too, marked `~`
- Umeå units are no longer extracted again whenever their department publishes a news item or the site links a page
  under its other language: unit pages are read without the news they list or tease, and with news items and the
  departments of a research group linked under their Swedish addresses
  ([#140](https://github.com/ec2u/data/issues/140))
- A page or an entry its source lists more than once is fetched, extracted and completed once a run, rather than once
  for every listing until its record is written, which spent the daily limit of the source on a single new page
- Pavia program and course links no longer come and go with catalogue outages: the answer of each catalogue page probe
	is kept, and a failed request leaves it as it stands instead of dropping the link or taking an older cohort page, so
	the affected offerings are no longer translated and classified again on the nights the catalogue fails to answer
- Program and course durations are stated in one form per span, so the Duration facets of the catalogues no longer
  list the same length of time twice and count each entry short: equivalent calendar spans are written alike, teaching
  and study hours are rounded to the whole hour, and the Salamanca teaching periods are read as the calendar terms
  their codes name rather than as counts of days
- Pages whose extraction or translation the model reasons itself out of room for are asked for again under a fresh
  seed instead of being dropped, and every such call is granted an output budget sized on the text it is given, so a
  long entry is no longer cut off run after run while a short one still fails fast on a runaway
- Classifications no longer report a turn cut short as a malformed answer, and spend at most fifteen tool-calling
  turns rather than fifty, bounding what one classification can cost
- Cloud runs of the loader log the source pages they are refused, with the status the site answered, and the mass
  retractions the safety floor blocks, so a pipe a site shuts out no longer ends quietly with nothing harvested
- Harvested pages embedding a large inline image, such as a photo pasted into a Umeå research group page, are read
  without exhausting the memory of the loader or sending the image to the model, which sees a placeholder in its place;
  the loader also runs with 1 GiB, as 512 MiB left too little room for the largest source pages it reads
- Units with long descriptions, such as the Umeå University Library, get their English translation instead of failing
  on every run with an answer cut short, while short ones stop early should the model fall into repeating itself
- Links and images in harvested event, unit, program and course descriptions lead back to the pages they were taken
  from, rather than to addresses on the hub that do not exist, wherever the source page linked them by a relative path
- Facet values hold still while their counts are recomputed, so values ticked in quick succession no longer land on
  another value sliding under the pointer, and pressing the name of a value ticks it rather than leaving the catalogue
- Names and texts held only in the language of a partner university reach readers whose browser accepts any language
	after their own, instead of showing an empty field or a bare address in their place
- Programs and courses carry English names for their providers and credentials, and no longer lose a translated text
	the model left out of its answer; placeholder texts from the source, such as `=` or `--`, are no longer stored
- API reference tables stay readable in narrow windows, scrolling sideways rather than crushing their descriptions to
  one word per line, and keep their column headings pinned on laptops and desktops
- Data pages load in Chrome and Edge on Windows, where every data request failed with HTTP status 404 and left panels
  and facets empty
- Home page dataset cards no longer open a gap above their descriptions in Safari
- Dataset counts on the home page line up with the first line of the dataset names
- Page introductions in the sidebar break at the same points in every browser
- The sidebar widens with the text on the widest screens, so page introductions keep their line breaks there
- Icons keep the height of the text they sit in on the deployed site, where they were drawn at an oversized default
- Catalogue filters set on one page no longer carry over to other pages of the deployed site, such as the home page
- Umeå events, units, programs and courses are no longer extracted again on every run: image addresses, such as staff
  photos and funder logos, carry a version the site draws anew for each page view, now dropped before a page is
  compared with the copy read on the previous run ([#119](https://github.com/ec2u/data/issues/119))
- The EU funding emblem follows the colour scheme pinned on the page, taking its negative version on a pinned dark
  scheme whatever the system setting ([#104](https://github.com/ec2u/data/issues/104))
- The EC2U logo keeps standing out on a dark colour scheme, pinned or taken from the system, framed by a white border
  tracing the outline of its flag as the EU emblem is ([#105](https://github.com/ec2u/data/issues/105))
- The EU funding acknowledgement closes the home page after the dataset cards, scrolling with them rather than standing
  in view, and rests at the bottom of the window when the page is too short to fill it
- Screen readers no longer announce the group headings of the API datatypes table as row headers relating to no data,
  as the headings of the properties table already read ([#108](https://github.com/ec2u/data/issues/108))
