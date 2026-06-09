# ISA Format Specification v2.7

> The ISA (Ideal State Articulation) is PAI's single source of truth per task/project.

## What the ISA Is

The ISA is one primitive with five identities:

1. **Ideal state articulation** — a Deutsch hard-to-vary explanation of what "done" looks like
2. **Test harness** — ISCs ARE the tests, with named probes
3. **Build verification** — passing ISCs verifies what was built
4. **Done condition** — task complete when all ISCs pass
5. **System of record** — the artifact that carries the full history

## Twelve Sections (Fixed Order)

```
## Problem          — Why this exists
## Vision           — What the ideal state looks like
## Out of Scope     — What is explicitly NOT included (anti-vision)
## Principles       — Thinking guardrails (substrate-independent)
## Constraints      — Solution-space guardrails (immovable mandates)
## Goal             — Single concrete statement of done
## Criteria         — ISCs: testable claims that decompose the goal
## Test Strategy    — How verification will be conducted
## Features         — Concrete deliverables (optional, derived from ISCs)
## Decisions        — Decision log with rationale
## Changelog        — Conjecture/refutation/learning entries
## Verification     — Evidence that ISCs pass
```

## ISC (Ideal State Criterion) Format

```markdown
- [ ] ISC-N: <testable claim>
  Probe: <binary tool command that returns 0 or 1>
```

### Rules

- **ID-stability:** ISC IDs never re-number. Splits → `ISC-N.M`. Drops → tombstone.
- **Binary probes:** Every ISC names a single binary tool probe. Vague criteria fail the granularity rule.
- **Anti-criteria:** Derived from Out of Scope. Format: `- [ ] ISC-N (Anti): <thing that must NOT happen>`

## Frontmatter

```yaml
---
slug: descriptive-kebab-case
status: active | completed | paused
created: ISO-8601
updated: ISO-8601
---
```

## Tier Requirements

Not all sections are required at every effort tier. See Algorithm v6.3.0 Tier Completeness Gate.

- **E1:** Problem + Goal + Criteria (minimal)
- **E2:** + Vision
- **E3:** + Out of Scope, Principles, Test Strategy
- **E4:** + Constraints, Decisions
- **E5:** + Changelog (full)

## File Location

- **Persistent things** (projects, apps, libraries): `<project-root>/ISA.md`
- **Ad-hoc work** (one-shot tasks): `MEMORY/WORK/{slug}/ISA.md`

## Lifecycle

1. **Scaffold** — Algorithm OBSERVE phase creates the initial ISA
2. **Iterate** — BUILD/EXECUTE phases refine ISCs, add Decisions
3. **Verify** — VERIFY phase runs probes against every ISC
4. **Complete** — all ISCs pass → Verification section populated
5. **Learn** — LEARN phase extracts to Changelog and Memory
