---
title: Units / EC2U / Translation
summary: Translates to English the names and descriptions of the units of every EC2U university that their sources state
  only in the local language. A large language model writes the translations, which are kept beside the local texts and
  flagged as AI-generated.
description: How the translation pipeline states English names and descriptions of units known locally only.
status: active
---

Gives English names and descriptions to the units of every EC2U university that their sources state only in the local
language, so the hub can be browsed in English throughout. The local texts are kept as the sources state them, and
every translation is flagged as generated.

> [!IMPORTANT]
> This pipeline uses a large language model (Google Gemini) to translate the texts it states. Its translations are
> flagged as AI-generated content, as the [AI Content Notice](/about/legal/ai) explains.

# 2026-12-11 – Unit Translation

Units are read from the store as composed from the leads of the other pipelines, with no external source, and their
local name and description are translated to English with a language model where no source states them in English.

The local language of a unit is the language of its university. Units with no university, or already named and
described in English, are left out.

The translation keeps proper names, eponyms, acronyms and identifiers as written, spells the unit type out in the name
(`Institut für Physik` is `Institute of Physics`), and keeps the line and paragraph breaks of the description. A text
already written in English is stated unchanged.

Each translated unit gets one lead of its own, stating the local texts it was translated from beside their English
translation and flagged as generated, so that composition merges the translations at the level of their language tag.
The lead is redone only when the local texts it was translated from change, and deleted once a source states the
English texts itself or the unit has nothing left to translate. A translation that fails leaves the lead as it stands,
to be tried again on a later run.

- **2026-12-11** – initial integration
