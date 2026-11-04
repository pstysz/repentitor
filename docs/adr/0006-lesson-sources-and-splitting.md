# 0006. Lesson sources and splitting

## Status
Accepted

Date: 2026-11-04

## Context
Lessons come from a Google Doc today.
Word upload and pasted text are planned.

## Options

### Option 1: Google Docs code paths throughout
- Cost: lowest now.
- Gain: the simplest first version.
- Loss: each new source needs changes across the pipeline.

### Option 2: A source port with adapters producing a common `SourceDocument`
- Cost: one interface and one adapter now.
- Gain: new sources add an adapter and leave the pipeline unchanged.
- Loss: a small abstraction before it is strictly needed.

## Decision
Use the port.
Pull adapters fetch on a schedule and push adapters receive files or text.
Only the Google Docs adapter ships now.
Splitting is a strategy per source.
Headings `# Lesson N` and `# HOMEWORK N` are used first.
A stored model split is the fallback when headings are missing.
Each learner has one source in the first version.
The data model allows more than one.

## Consequences
- Positive: Word upload and pasted text become additions, not rewrites.
- Positive: splitting is testable per source.
- Negative: the port is built before a second adapter exists.
- Negative: the first version limits a learner to one source.
