---
title: Events › Coimbra › University
summary: Integration status for Coimbra events
description: Integration status for the Coimbra university events dataset.
status: active
---

Authoritative integration status for the Coimbra university events dataset.

# 2022-02-26 – AI extraction

Event catalogue extracted by scanning the site event search service; event info extracted by AI from event pages.

| Source                     | Description         | Notes                                                                                                                                     |
|----------------------------|---------------------|-------------------------------------------------------------------------------------------------------------------------------------------|
| https://agenda.coimbra.pt/ | agenda Coimbra [pt] | harvested                                                                                                                                 |
| https://content.fw.uc.pt   | content API [pt]    | alternate REST/JSON API; homepage `/v1/agenda/events/homepage`, search `/v1/agenda/events/search`, detail `/v1/agenda/events/{event_key}` |

Event pages embed no structured metadata such as schema.org JSON-LD; the content API is the only structured source.
The page of an event held more than once states each session in a block of its own (class `border-l-4`) and lists the
blocks in an order that varies between requests, so they are read in the order of their text.

- **2026-12-09** – sessions of an event are read in one order, as the site lists them in varying order and an
	unchanged page was extracted again whenever the order moved
- **2026-10-05** – event pages the model declines to read (`RECITATION`) or answers in a runaway loop (`MAX_TOKENS`) are
	skipped and retried on the next run, instead of aborting it; venue postal codes are no longer extracted, as the model
	invented them for pages stating none
- **2025-05-08** – migrated from https://agenda.uc.pt/ to https://agenda.coimbra.pt/
- **2022-02-26** – initial integration
