# PTKT Engineering Sources

These sources support `ENGINEERING_BIBLE.md`. Normal coding tasks should use the distilled Bible and `RULE_ROUTER.md`; do not reread entire books for every change.

**Source-audit baseline:** 2026-09-02.

## User-supplied engineering books

1. **Code Complete, 2nd Edition** — Steve McConnell
   - Construction, complexity management, defensive programming, debugging, code quality and measured tuning.

2. **Refactoring, 2nd Edition** — Martin Fowler
   - Behavior-preserving change, safe small steps, code smells, encapsulation and test-backed restructuring.

3. **Effective TypeScript, 2nd Edition** — Dan Vanderkam
   - Type modeling, narrowing, runtime/type boundaries, `unknown`/`any`, public contracts and strictness.

4. **Designing Data-Intensive Applications, 1st Edition** — Martin Kleppmann
   - Transactions, consistency, concurrency, partial failure, event ordering/replay, schema evolution and derived state.

The PTKT Bible uses the same audited engineering source family as the user's APIVN Engineering Bible. The operational rules are copied/distilled into this repository so PTKT agents do not need to depend on APIVN project context.

## Official online engineering source

5. **Software Engineering at Google** — Titus Winters, Tom Manshreck, Hyrum Wright
   - Official edition: https://abseil.io/resources/swe-book/html/toc.html
   - Maintainability over time, canonical project rules, small changes, review, testing, documentation, dependency/build/CI and API evolution.

## Product source, not engineering book

- TrendSpider Help Center: https://help.trendspider.com/

TrendSpider is consulted for desired technical-analysis/product behavior only. It does not replace engineering reasoning, and engineering books do not replace TrendSpider behavior authority.

## Living/current sources

Use current official documentation when the affected contract is versioned or security-sensitive:

- Binance APIs;
- Cloudflare Pages/Workers;
- Supabase/Postgres;
- React/Vite/TypeScript;
- OWASP ASVS/Cheat Sheets;
- any other provider/platform actually used by the affected path.

## Bible files

- `ENGINEERING_BIBLE.md` — PTKT operational rules.
- `RULE_ROUTER.md` — task -> smallest relevant rule slice.
- `SOURCE_MAP.md` — deeper-source routing.
- `AI_WORKFLOW.md` — mandatory execution workflow.

## Maintenance rule

Update the Bible only when a repeated engineering failure exposes a real gap, a source materially improves a rule, or an existing rule is ambiguous/harmful. Project-specific product behavior belongs in `AGENTS.md`, feature docs, or verified TrendSpider references rather than growing a generic rule for every incident.
