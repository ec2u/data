---
title: Units / Poitiers / RNSR
summary: Lists the research units Université de Poitiers supervises, from the open data export of the French national
  register of research structures (RNSR). Each unit is stated with its name and type in French, its acronym, website,
  parent structures and broad EuroSciVoc fields.
description: How the RNSR pipeline states the research structures Poitiers University supervises as leads on units.
status: planned
---

Lists the research units Université de Poitiers supervises, as the French national register of research structures
(RNSR) records them: their names, types, acronyms, websites, parent structures and broad scientific fields. English
names are left to the translation pipeline.

# 2026-12-11 – RNSR Register

Units are read from the JSON export of the RNSR register, filtered to the structures Université de Poitiers is a
supervising body (`tutelle`) of, with one unit fragment per structure.

| Source                                                                   | Description                                      |
|--------------------------------------------------------------------------|--------------------------------------------------|
| [data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/…][rnsr-export] | RNSR bulk export, structures under Poitiers [fr] |

Each structure is keyed by its national structure number (`numero_national_de_structure`), which is also stated as its
identifier. Its register record (`fiche_rnsr`) is the page defining it. Only web addresses are kept from the record and
from the website (`site_web`), and missing facts come as `null` rather than being left out. An export that fails to be
retrieved yields no fragments at all, so the leads of the previous scan stay as they were.

The website is also offered on each lead as its follow-up page, where a later extraction step may look for the facts the
register leaves out. A structure listing no website offers none, and a lead whose follow-up page no longer matches the
website of its structure is written again on the next scan, even where the facts the lead states are unchanged.

The name (`libelle`) and the structure type (`type_de_structure`) are stated in French, as the register writes them. The
acronym (`sigle`) is carried over unchanged, and translations into other languages are left to curation.

Parents come from the parent numbers the register states (`numero_de_structure_parent`): each structure links the units
its parents' leads are pinned to. A parent with no lead yet is linked by a later run once its own lead is stated, and
one the export does not list, such as a structure of another institution, is left out.

Each scientific domain (`domaine_scientifique`) is mapped by a fixed table to the broad EuroSciVoc fields it spans,
which curation refines rather than replaces. A domain missing from the table is logged and left out, so a domain the
register adds later shows up in the logs as a warning until the table is extended to cover it.

The people in charge (`prenom_du_responsable` and `nom_du_responsable`) are not stated yet. A fragment can only link a
person identifier derived from the name, so the name itself would be lost and no person could be published for it.

Every scan rebuilds the fragment of each structure and writes only those differing from the lead the pipeline stored for
the same unit. A structure unchanged in the register thus costs nothing downstream, while a change to the mapping
reaches every unit it affects on the next scan, with no version number to bump by hand.

Once a scan completes, the pipeline deletes its leads for the structures the export no longer lists, unless the export
lists far fewer structures than before. It never removes a unit, which the reaper does once no lead backs it.

- **2026-12-11** – websites offered on leads as follow-up pages
- **2026-12-11** – units published by composition, with English names translated by curation
- **2026-12-11** – scientific domains mapped to EuroSciVoc fields
- **2026-12-11** – initial integration

[rnsr-export]: https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/fr-esr-structures-recherche-publiques-actives/exports/json?where=%22Universit%C3%A9%20de%20Poitiers%22%20in%20tutelles
