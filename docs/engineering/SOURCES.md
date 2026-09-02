# PTKT Engineering Sources

These sources support `ENGINEERING_BIBLE.md`. Normal coding tasks should use the distilled Bible and `RULE_ROUTER.md`; do not reread entire books for every change.

**Source-audit baseline:** 2026-09-03.

Exact filenames, checksums, line counts and source-quality notes for the current user-supplied Markdown pack are recorded in `BOOK_SOURCE_MANIFEST.md`. Full book text is intentionally kept in the user's ChatGPT File Library rather than duplicated in this repository.

## User-supplied engineering books

1. **Code Complete, 2nd Edition** — Steve McConnell
   - Current Library file: `code-complete.md`.
   - Construction, complexity management, defensive programming, debugging, code quality and measured tuning.

2. **Refactoring** — Martin Fowler
   - Current Library file: `refactoring.md`.
   - The supplied Markdown is the original/first-edition structure (Java/JUnit, 15 chapters), not the 2018 second edition.
   - Behavior-preserving change, safe small steps, code smells, encapsulation and test-backed restructuring.

3. **Effective TypeScript, 2nd Edition** — Dan Vanderkam
   - Current Library file: `effective-typescript.md`.
   - Type modeling, narrowing, runtime/type boundaries, `unknown`/`any`, public contracts and strictness.

4. **Designing Data-Intensive Applications** — Martin Kleppmann
   - Current Library file: `designing-data-intensive-applications.md`.
   - The supplied Markdown identifies itself as a first-edition early-release/unfinalized export and ends at Chapter 11; do not claim final-edition Chapter 12 coverage from this file.
   - Transactions, consistency, concurrency, partial failure, event ordering/replay, schema evolution and derived state.

The operational PTKT Bible is distilled into this repository so routine coding work does not depend on loading the original books. The original Markdown sources are used only when a routed rule needs deeper context or when auditing/maintaining the Bible.

## Official online engineering source

5. **Software Engineering at Google** — Titus Winters, Tom Manshreck, Hyrum Wright
   - Current Library file: `software-engineering-at-google.md`.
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
- `BOOK_SOURCE_MANIFEST.md` — exact Library files/checksums/source-quality contract.
- `book-indexes/*.md` — exact chapter/item navigation for targeted deep reads.
- `AI_WORKFLOW.md` — mandatory execution workflow.

## Maintenance rule

Update the Bible only when a repeated engineering failure exposes a real gap, a source materially improves a rule, or an existing rule is ambiguous/harmful. Project-specific product behavior belongs in `AGENTS.md`, feature docs, or verified TrendSpider references rather than growing a generic rule for every incident.

When a replacement/newer book source is supplied, update `BOOK_SOURCE_MANIFEST.md`, the matching `book-indexes/` file and any edition labels before using it as the current deep source.
