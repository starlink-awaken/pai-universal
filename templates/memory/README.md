# Memory System

> Three-tier compounding memory: WORK → LEARNING → KNOWLEDGE

## Tiers

### WORK (short-term)
Active work in progress. Session state, current ISA, running tasks.
- Retained: during active work session
- Promoted to: LEARNING when work completes
- Location: `data/memory/WORK/`

### LEARNING (medium-term)
Extracted patterns, feedback signals, failure modes, corrections.
- Retained: indefinitely, reviewed periodically
- Promoted to: KNOWLEDGE when patterns stabilize
- Location: `data/memory/LEARNING/`

### KNOWLEDGE (long-term)
Stable knowledge about the user, preferences, proven patterns.
- Retained: permanent
- Rarely pruned, only on explicit request
- Location: `data/memory/KNOWLEDGE/`

## Entry Format

```markdown
---
id: <unique-id>
type: note | feedback | signal | learning | wisdom
title: Human-readable title
timestamp: ISO-8601
tags: comma, separated, tags
---

Content in markdown.
```

## Lifecycle

```
Work completes → extract learnings → LEARNING
Pattern repeats → consolidate → KNOWLEDGE
Feedback captured → LEARNING
```
