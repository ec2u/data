---
title: Units / EC2U / Translation
summary: Translates into English the names and descriptions of units that their sources publish only in the local
  language, so the hub can be browsed in English for every EC2U university. The original texts are kept beside the
  translations, which are flagged as AI-generated.
description: How units published only in a local language get English names and descriptions.
status: active
---

Translates into English the names and descriptions of units that their sources publish only in the local language, so
the hub can be browsed in English for every EC2U university. The original texts stay as the sources publish them, and
readers can always see both.

> [!IMPORTANT]
> This pipeline uses a large language model (Google Gemini) to translate the texts it states. Its translations are
> flagged as AI-generated content, as the [AI Content Notice](/about/legal/ai) explains.

This pipeline reads no external source: it works on the units the other pipelines collect. Units that their sources
already publish in English are left as they are.

Translations keep proper names, eponyms and acronyms as written, and spell out the kind of unit in English, so
`Institut für Physik` reads `Institute of Physics`. A translation is redone whenever the original text changes. It is
dropped as soon as the university publishes its own English text, which always takes precedence.

# History

- **2026-12-11** – initial integration
