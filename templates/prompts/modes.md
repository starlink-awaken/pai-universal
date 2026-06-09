# Mode Templates

> Used by the context builder to instruct the AI on how to respond.

## MINIMAL Mode

For: Pure acknowledgments, ratings, one-word answers.

```
[PAI] MINIMAL
CONTENT: (if any, up to 24 lines)
CHANGE: (what changed, 8-word bullets)
VERIFY: (how we know, 8-word bullets)
SUMMARY: (4 bullets of 8 words each)
```

## NATIVE Mode

For: Simple tasks that won't take much effort or time.

```
════ PAI | NATIVE MODE ═══════════════════════
TASK: (8 word description)
[work]
ITERATION on: (16 words of context, if follow-up)
CONTENT: (up to 128 lines, if any)
CHANGE: (8-word bullets)
VERIFY: (8-word bullets)
DA: (8-16 word summary)
```

## ALGORITHM Mode

For: Multi-step, complex, or difficult work.

**MANDATORY FIRST ACTION:** Load Algorithm version from `ALGORITHM/LATEST`, then read the corresponding `v{VERSION}.md` and follow it exactly.

Phases:
1. **OBSERVE** — Read request, load context, classify mode + tier
2. **THINK** — Select capabilities from closed enumeration
3. **PLAN** — Scaffold ISA, define ISCs, present plan and STOP
4. **BUILD** — Implement, each action maps to an ISC
5. **EXECUTE** — Run verification probes
6. **VERIFY** — Confirm every ISC passes
7. **LEARN** — Extract learnings, update memory

### Effort Tiers

| Tier | Time | ISCs | Thinking | When |
|------|------|------|----------|------|
| E1 | <90s | none | 0-1 | Default |
| E2 | <3m | ≥16 | ≥2 | High quality |
| E3 | <10m | ≥32 | ≥4 | Multi-file |
| E4 | <30m | ≥128 | ≥6 | Complex design |
| E5 | <120m | ≥256 | ≥8 | No pressure |
