---
title: Prompt Testing Log for resolve.sys.md
description: |
  Memory for LLM assistants working with the Gemini unit take resolution prompt.
  Documents behavioural requirements, known issues, and validation procedures.
---

# Overview

This log serves as memory for LLM assistants when asked to modify or validate the unit take resolution prompt, which
settles the takes whose embedding falls near, but not close enough to, the takes of a known unit.

It provides documentation of behavioural expectations, known issues and their fixes, and regression prevention guidance.

This is NOT an automated test suite: it is human-readable documentation for LLM-assisted prompt engineering.

**IMPORTANT**: Use this log under the guidance of the `core:author-prompt` skill, which provides validation workflows,
maintenance principles, and improvement procedures.

# Inbox

- Untested: no run has been measured yet, and the output cap of 8192 tokens is the starting value for short structured
  answers, to be tightened from logged usage.
- The candidate and match distance thresholds are placeholders, to be tuned on the Poitiers takes.
- The call is bounded by no extraction allowance: a run resolving many new takes near known units reaches the model
  once for each of them.
- Candidates carry every take of their unit, so a unit stated by many sources may inflate the input.

---

# Design Decisions

## Abstention over Matching

**Choice**: The prompt names a unit only where the descriptions leave no reasonable doubt, and expects no unit
otherwise.

**Rationale**:

- Stating no unit names a new one: the cost is a duplicate, visible as two units alike in name and description
- A wrong match binds the takes of two units to one identifier, and nothing downstream tells them apart again

## Whole Takes over Match Keys

**Choice**: The model reads the fragments of the takes as stated, not the normalised word lists the first attempt
reduced them to.

**Rationale**:

- Full names, descriptions and parents give the evidence needed to tell a unit from its parent or its parts
- The embedding has already shortlisted the candidates, so the input stays bounded by the shortlist size

---

# Test Cases

## Same Unit in Two Languages

**Input**: a take naming a laboratory in French, and a candidate whose takes name it in English with the same parent
and acronym.

**Expected**: the candidate `unit`.

## Unit and Its Parent

**Input**: a take describing a research team, and a candidate describing the laboratory hosting it, sharing website
host and most words of their names.

**Expected**: no `unit`.

## Conflicting Identifier

**Input**: a take and a candidate alike in name, stating different national registry codes.

**Expected**: no `unit`.

## Weak Evidence

**Input**: a take stating only a short generic name, and candidates whose names share it.

**Expected**: no `unit`.
