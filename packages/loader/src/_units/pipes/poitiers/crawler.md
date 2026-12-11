---
title: Units › Poitiers › University
summary: Discovery agent crawling the university directories for the research units of Poitiers University
description: How a discovery agent would navigate four directories on the Poitiers University sites to state unit leads.
status: planned
---

# 2026-12-11 – Directory Crawl

Units would be found by navigating four directories on the university sites, each with a scope of its own, and stating a
lead for each page judged to describe a unit. The crawl would add the federative institutes, laboratory pages,
departments and technological platforms RNSR does not state, while its laboratory leads attach to the units RNSR names.

| Source                                                  | Description                               | Notes                             |
|---------------------------------------------------------|-------------------------------------------|-----------------------------------|
| [univ-poitiers.fr/…/les-laboratoires/][ifr]             | Research institutes and laboratories [fr] | 5 IFR, then 37 laboratories       |
| [univ-poitiers.fr/en/…/research-institutes/][ifr-en]    | Research institutes and laboratories [en] |                                   |
| https://www.univ-poitiers.fr/fiches-structures/         | Structures directory [fr]                 | research units among ~360 entries |
| https://sha.univ-poitiers.fr/departements/              | SHA faculty departments [fr]              | 8+ departments                    |
| [univ-poitiers.fr/…/plateformes-technologiques/][pf]    | Technological platforms [fr]              | 5 of 16 announced platforms       |
| [univ-poitiers.fr/en/…/technological-platforms/][pf-en] | Technological platforms [en]              |                                   |

Each seed names its leads from a key of its own and hints at a parent where its structure states one:

- **IFR listing**: a two-step crawl, from the listing to each IFR page, which lists its member laboratories; IFR are
	keyed by page slug and laboratories by host, each laboratory hinting at its IFR as parent. The laboratory sites on
	`<acronym>.labo.univ-poitiers.fr` give the descriptions RNSR lacks
- **Structures directory**: a paged listing (`/page/<N>/`) where research units sit among administrative services, so
	only pages judged to describe a unit yield leads, keyed by `fiches-structures/<slug>`, with no parent hint
- **SHA departments**: the only department directory found, keyed by department page and hinting at the SHA faculty;
	whether other faculties publish one is open with the local coordinator
- **Platforms**: keyed by page slug, with no parent hint; one platform page is on an external host, and the full list of
  platforms is requested from the local coordinator

IFR pages name laboratories by acronym and site rather than by RNSR number, so the reconciler has to match them to RNSR
leads on acronym or website host. Whether the few research units among some 360 entries of the structures directory
justify judging every page is still open. SHA departments hint at a faculty no seed states, so their parent stays
unlinked until one does.

- **2026-12-11** – initial survey

[ifr]: https://www.univ-poitiers.fr/decouvrir-la-recherche/equipes-de-recherche/les-laboratoires/

[ifr-en]: https://www.univ-poitiers.fr/en/find-more-about-our-research/research-institutes/

[pf]: https://www.univ-poitiers.fr/accompagner-les-entreprises/innover/plateformes-technologiques/

[pf-en]: https://www.univ-poitiers.fr/en/discover-the-research/technological-platforms/
