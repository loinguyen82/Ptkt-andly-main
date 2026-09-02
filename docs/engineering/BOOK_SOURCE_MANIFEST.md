# PTKT Engineering Book Source Manifest

This manifest identifies the exact user-supplied Markdown sources that back the PTKT Engineering Bible.

The repository intentionally stores **routing/index metadata, not full copyrighted books**. The full Markdown books should be kept in the user's ChatGPT File Library as individual files using the exact filenames below. Agents use this manifest to verify that the retrieved source is the expected book before reading a deeper section.

**Validated source pack:** `mineru_markdown_5_books.zip`  
**Validated on:** 2026-09-03  
**Archive SHA-256:** `72302f6d618783a8023744edcff52c8c7241276aa6bd515ea4d70fc980e376b5`

## Exact source files

| Source | Expected Library filename | Lines | Bytes | SHA-256 |
|---|---|---:|---:|---|
| Effective TypeScript, 2nd Edition | `effective-typescript.md` | 16,308 | 783,209 | `3f3668ab117c7d47d3504d594bc1e9c14c9b02fb9cb33ec9e2eb7ce364a29d41` |
| Designing Data-Intensive Applications — supplied first-edition early-release export | `designing-data-intensive-applications.md` | 9,136 | 1,083,773 | `265d47fd7e7ffd686a4b18baf9543552426901bfb0425723faa36bd23ce38e12` |
| Software Engineering at Google | `software-engineering-at-google.md` | 9,905 | 1,369,463 | `5948daeb1b6b2d35b83f1393c70000ba17e1eb51118c7d25f0fa3ca5406af02f` |
| Refactoring — user-supplied first edition | `refactoring.md` | 11,374 | 633,733 | `7cb8ff40e1a400acae971f1a000476ea814f635a2023d868cfd4c2d8356e0ccf` |
| Code Complete, 2nd Edition | `code-complete.md` | 29,037 | 2,180,552 | `4a55ef1f5dff3f39300ae7b88a064971c8e6b8238469795700dbc56701eace49` |

### Source-quality notes

- `designing-data-intensive-applications.md` identifies itself as an early-release/unfinalized first-edition export and ends with Chapter 11, **Stream Processing**. The final-edition Chapter 12 is not present in this supplied Markdown. Do not claim full final-edition coverage from this file.
- `refactoring.md` is the original/first-edition book structure: Java/JUnit examples and a 15-chapter catalog ending with “Putting It All Together.” It is **not** the 2018 second edition. PTKT source metadata must route to the edition actually supplied rather than assuming a different edition.

## Deep-source retrieval contract

Normal coding tasks do not start from the books.

```text
AGENTS.md
  -> inspect actual code/tests/types/config/runtime
  -> identify root cause + owner
  -> RULE_ROUTER.md
  -> relevant ENGINEERING_BIBLE.md rules
  -> SOURCE_MAP.md only if deeper context is needed
  -> matching book index in docs/engineering/book-indexes/
  -> retrieve the exact same-named Markdown source from File Library
  -> read only the smallest relevant chapter/item/section
  -> apply the useful principle
  -> implement + verify
```

Rules:

1. Do not load all five books for one task.
2. Do not read an entire book when one chapter/item is sufficient.
3. Search the **exact Library filename + exact chapter/item heading** from the repo index.
4. Prefer current official documentation over books for versioned provider/framework/platform contracts.
5. Prefer current first-party TrendSpider material over books for intended TA/product behavior.
6. If the expected Library file cannot be retrieved, do **not** claim to have read it. Use the distilled Bible and say the deeper source was unavailable.
7. If a future uploaded edition changes, update this manifest, its checksum, the matching index, and any edition labels before using that source as canonical.

## Repo indexes

- `book-indexes/effective-typescript.md`
- `book-indexes/designing-data-intensive-applications.md`
- `book-indexes/software-engineering-at-google.md`
- `book-indexes/refactoring.md`
- `book-indexes/code-complete.md`
