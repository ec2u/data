---
title: Poitiers
summary: Discovery agents for the research units of Poitiers University
description: The discovery agents that could state the research units of Poitiers University, with the seeds each reads.
---

Poitiers units come today from one discovery agent reading the RNSR national register, which states the research
structures the university supervises under stable national identifiers. Two more agents would close the gaps the
[directory survey](https://ec2u.atlassian.net/wiki/x/AQA1PQ) records. A web crawler reading four directories on the
university sites would add federative institutes, laboratory pages, departments and technological platforms. An auréHal
reader could add a second catalogue. RNSR stays the identity anchor: the other agents name units RNSR already states,
and their leads attach to them.

# Open Points

- **Laboratory matching**: IFR pages name laboratories by acronym and site, not by RNSR number, so the reconciler has to
	match them to RNSR leads on acronym or website host
- **auréHal role**: whether auréHal states leads of its own or serves only to cross-check RNSR
- **Structures directory**: whether the few research units among some 360 service entries justify judging every page
- **Missing parents**: SHA departments hint at a faculty no seed states, so their parent stays unlinked until one does

# Agents

| Agent          | Kind      | Seeds                                                         | Units                                            |
|----------------|-----------|---------------------------------------------------------------|--------------------------------------------------|
| RNSR reader    | catalogue | RNSR export                                                   | laboratories, federations, other units           |
| Web crawler    | web       | IFR listing, structures directory, SHA departments, platforms | institutes, laboratories, departments, platforms |
| auréHal reader | catalogue | auréHal structures                                            | laboratories and laboratory groups               |

No institute sheet states Poitiers units, so no institute sheet reader runs for Poitiers, and they take part in no
virtual institute.

## RNSR Reader

Reads the [RNSR export][rnsr-export], filtered to the structures Poitiers supervises, as the [agent notes](rnrs.md) detail.

- **Leads**: one per structure, keyed by its national structure number, which is also published as the unit code
- **Facts**: name and type in French, acronym, website, register record as the defining page, and the broad EuroSciVoc
	fields its scientific domains map to; heads are left out until fragments can carry person names
- **Parent hints**: every parent number the export states, including those naming structures of other institutions,
	which stay unlinked until a lead from some other seed states them as units of their own

## Web Crawler

Navigates four directories on the university sites, each with a scope of its own.

| Seed                                                                             | Leads                             | Key                            | Parent hint           |
|----------------------------------------------------------------------------------|-----------------------------------|--------------------------------|-----------------------|
| [univ-poitiers.fr/…/les-laboratoires/][ifr] ([en][ifr-en])                       | 5 IFR, then 37 laboratories       | IFR page slug, laboratory host | IFR, for laboratories |
| https://www.univ-poitiers.fr/fiches-structures/                                  | research units among ~360 entries | `fiches-structures/<slug>`     | none                  |
| https://sha.univ-poitiers.fr/departements/                                       | 8+ SHA departments                | department page                | SHA faculty           |
| [univ-poitiers.fr/…/plateformes-technologiques/][platforms] ([en][platforms-en]) | 5 of 16 announced platforms       | platform page slug             | none                  |

- **IFR listing**: a two-step crawl, from the listing to each IFR page, which lists its member laboratories; the
	laboratory sites on `<acronym>.labo.univ-poitiers.fr` give the descriptions RNSR lacks
- **Structures directory**: a paged listing (`/page/<N>/`) where research units sit among administrative services, so
	only pages judged to describe a unit yield leads
- **SHA departments**: the only department directory found; whether other faculties publish one is open with the local
	coordinator
- **Platforms**: one platform page is on an external host; the full list of platforms is requested from the local
	coordinator

## auréHal Reader

Reads the [auréHal structures][aurehal-json] under Poitiers. auréHal is the HAL open archive's reference directory of
research structures, which the university pointed to in 2024 as an alternative to RNSR.

- **Leads**: one per structure, keyed by its HAL identifier
- **Coverage**: 68 valid structures directly under the university, 43 laboratories, 24 laboratory groups and 1 research
  team; teams nested under laboratories, if any, are not counted yet

[rnsr-export]: https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/fr-esr-structures-recherche-publiques-actives/exports/json?where=%22Universit%C3%A9%20de%20Poitiers%22%20in%20tutelles

[aurehal-json]: http://api.archives-ouvertes.fr/ref/structure/?q=parentDocid_i:54493&fq=valid_s:VALID

[ifr]: https://www.univ-poitiers.fr/decouvrir-la-recherche/equipes-de-recherche/les-laboratoires/

[ifr-en]: https://www.univ-poitiers.fr/en/find-more-about-our-research/research-institutes/

[platforms]: https://www.univ-poitiers.fr/accompagner-les-entreprises/innover/plateformes-technologiques/

[platforms-en]: https://www.univ-poitiers.fr/en/discover-the-research/technological-platforms/
