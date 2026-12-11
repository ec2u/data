---
title: Units › Poitiers › auréHal
summary: Ingestion pipeline reading auréHal for the research units of Poitiers University
description: How an auréHal pipeline would state the research structures listed under Poitiers University as reports on units.
status: planned
---

# 2026-12-11 – auréHal Structures

Units would be read from auréHal, the reference directory of research structures of the HAL open archive, which the
university pointed to in 2024 as an alternative to RNSR, with one report per structure keyed by its HAL identifier.

| Source                                              | Description                            |
|-----------------------------------------------------|----------------------------------------|
| [api.archives-ouvertes.fr/ref/structure/…][aurehal] | auréHal structures under Poitiers [fr] |

The query lists 68 valid structures directly under the university: 43 laboratories, 24 laboratory groups and 1 research
team. Teams nested under laboratories, if any, are not counted yet. Whether auréHal states reports of its own or serves
only to cross-check RNSR, which stays the identity anchor for Poitiers units, is still open.

- **2026-12-11** – initial survey

[aurehal]: http://api.archives-ouvertes.fr/ref/structure/?q=parentDocid_i:54493&fq=valid_s:VALID
