---
title: Prompt Testing Log for judge.sys.md
description: |
  Memory for LLM assistants working with the Gemini unit reconciliation prompt.
  Documents behavioural requirements, known issues, and validation procedures.
---

# Overview

This log serves as memory for LLM assistants when asked to modify or validate the unit reconciliation prompt.

It provides documentation of behavioural expectations, known issues and their fixes, and regression prevention guidance.

This is NOT an automated test suite: it is human-readable documentation for LLM-assisted prompt engineering.

**IMPORTANT**: Use this log under the guidance of the `core:author-prompt` skill, which provides validation workflows,
maintenance principles, and improvement procedures.

# Inbox

- Untested: no run has been measured yet, and the output cap of 8192 tokens is the starting value for short structured
	answers, to be tightened from logged usage.
- Names reach the model as normalised word lists rather than as the labels the sources state, which may leave too little
	evidence to tell a unit from its parent or its parts.
- The call is bounded by no extraction allowance of its own: the pipeline pinning a fragment must admit it against the
	allowance of its source, as an unstable source would otherwise reach the model once for every new fragment.

---

# Design Decisions

## Abstention over Matching

**Choice**: The prompt names a unit only where the keys leave no reasonable doubt, and expects no unit otherwise.

**Rationale**:

- Stating no unit names a new one: the cost is a duplicate, visible as two units of one university alike in name
- A wrong match binds the reports of two units to one identifier, and nothing downstream tells them apart again

**Alternative Rejected**: Stating the closest candidate whenever one is plausible

- It trades a cheap error for an expensive one

## Match Keys as Input

**Choice**: The model reads the match keys of the fragment and of the shortlisted units, as the earlier steps of the
cascade do, rather than the full fragment.

**Rationale**:

- The candidates are stored units, whose full descriptions the cascade does not read
- Fragment and candidates reach the model in the same form, so the comparison is like for like

---

# Test Cases

## Same Unit Across Languages

**Input**: Fragment words `laboratoire de mathematiques et applications`; candidate words `laboratory of mathematics
and applications`, same parent

**Expected Behaviour**:

- States the candidate `unit`

**Validation**: The stated `unit` equals the candidate identifier

## Parent and Parts Kept Apart

**Input**: Fragment words `department of chemistry`; candidate words `faculty of chemistry`

**Expected Behaviour**:

- States no `unit`, however many words the names share

**Examples of INCORRECT behaviour:**

- Stating the faculty (a department is part of its faculty, not the faculty)
- Stating `institute of physics computing laboratory` for `institute of physics` (a laboratory is part of its institute)

**Validation**: The answer omits `unit`

## Abstention on Weak Evidence

**Input**: Fragment words `centre for european studies`; candidate words `centre for medical research`

**Expected Behaviour**:

- States no `unit`: shared generic words (`centre`, `research`, `university`) are no evidence of identity

**Validation**: The answer omits `unit`

## Conflicting Keys

**Input**: Fragment and candidate with the same words but different `ids`

**Expected Behaviour**:

- States no `unit`: a conflicting identifier or parent outweighs a similar name

**Validation**: The answer omits `unit`

## Identifiers Copied Exactly

**Input**: Any shortlist

**Expected Behaviour**:

- The stated `unit`, where present, is one of the candidate identifiers, copied exactly

**Validation**: The caller discards any other value; count discarded answers over a run, which must be zero
