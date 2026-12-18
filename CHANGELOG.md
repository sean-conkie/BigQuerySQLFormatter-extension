# Changelog

## 0.10.0 - 2026-12-18

### Notable changes

Formatting and Fix All now change more of your SQL by default. Each rule can be
turned off in the rule settings, for example `"CV10": { "enabled": false }`.

- **Consistent quotes for strings (new CV10, on by default).** String and bytes
  literals use single quotes, unless switching would need extra escapes, so
  `"abc"` becomes `'abc'` but `"it's"` stays as it is. The value of a string
  never changes. To prefer double quotes, or whichever style the file uses
  first, set `"CV10": { "options": { "preferred_quoted_literal_style":
  "double_quotes" } }` (or `"consistent"`).
- **No brackets around whole statements (new CV07, on by default).**
  `(select a from t);` becomes `select a from t;`, including pipe queries and
  statements inside scripting blocks. Brackets that are only part of a
  statement, such as `UNION` operands, are left alone.
- **Five more rules now fix what they report**, through Quick Fix, Fix All and
  Format Document:
  - LT09 puts each SELECT target (and each pipe SELECT, EXTEND or AGGREGATE
    item) on its own line.
  - LT10 moves `DISTINCT`, `ALL` and `AS STRUCT` onto the SELECT line.
  - LT11 puts `UNION`, `INTERSECT` and `EXCEPT` on their own line.
  - AL05 adds the table alias to unqualified columns when there's only one
    table to choose from. It makes no change if RF03 is set to `unqualified`.
  - ST08 turns `DISTINCT(a)` into `DISTINCT a`. `DISTINCT (a, b)` is left
    alone, because removing those brackets would change the result.

  Fixes that would mean guessing, or could change a query's results, aren't
  made.

### Added

- **Code navigation:** Outline view, breadcrumbs and folding for statements,
  CTEs, subqueries, CASE and scripting blocks and block comments, plus
  **Go to Definition** and **Find All References** for CTE names and table
  aliases, including pipe aliases.
- **Two new quick actions on every diagnostic:** *Disable CODE for this line*
  adds the rule to a `-- noqa:` comment on that line, and *Show documentation*
  opens the rule's page.

## 0.9.0 - 2026-11-20

### Notable changes

Formatting and Fix All now change more of your SQL by default, mostly in pipe
queries. Each rule can be turned off in the rule settings, for example
`"LT91": { "enabled": false }`.

- **Pipe stages on their own lines (new LT91, on by default).** Every `|>`
  stage starts a new line, aligned with its input, including nested pipelines.
  LT02 now also indents pipe stage bodies, such as wrapped SELECT lists,
  GROUP BY lists and WHERE conditions.
- **Operators at the start of wrapped lines (new LT03, on by default).** When
  an expression wraps, `AND`, `OR`, comparison and arithmetic operators move to
  the start of the next line. To keep them at the end of the line instead, set
  `"LT03": { "options": { "line_position": "trailing" } }`.
- **JOIN indentation (LT02).** JOIN lines are indented two spaces under their
  FROM, ON lines two spaces further, and wrapped conditions two more. Existing
  JOINs are re-indented when you format.
- **More rules check pipe queries.** LT04, LT06-LT11, LT15 and the opt-in LT90,
  plus ST01, ST02, ST04, ST07-ST09, CV03, CV06, CV08 and CV12, now check pipe
  queries, and fix them where the rule has a fix. A pipe `RIGHT JOIN` is
  reported but never rewritten, because swapping it would change the results.
- **`MATCH_RECOGNIZE` and `GRAPH_TABLE` queries are now checked** by the
  aliasing (AL), ambiguous (AM) and references (RF) rules. Pattern variables are
  recognised in MEASURES and DEFINE, graph variables in COLUMNS, and the
  enclosing query sees the declared output columns. You may see new warnings
  here, for example AL06 when a `MATCH_RECOGNIZE` or `GRAPH_TABLE` source has
  no alias. Graph names keep their exact case, and layout and structure rules
  still leave these queries alone.

### Added

- LT03 (`layout.operators`): operator position on wrapped lines, with the
  `line_position` option (`leading`, the default, or `trailing`).
- LT91 (`layout.pipe_stages`): one pipe stage per line.

### Fixed

- Removing `AS` from a column alias (AL02) no longer leaves a double space
  before the alias, including after CASE rewrites by ST02 and ST04.
- Formatting JOINs together with ST09, LT15 and LT90 now settles on one result
  instead of changing on each run, including nested queries and multiple joins.

## 0.8.0 - 2026-11-04

### Notable changes

- The extension now works in Restricted Mode (untrusted workspaces): linting and
  formatting run as normal, and the BigQuery features stay disabled. Previously
  Visual Studio Code disabled the whole extension there.
- New, optional BigQuery features can send your SQL (dry runs) or dataset, table
  and column lookups (completions) to Google BigQuery using your own Google
  credentials. Both are **off by default** and only run after you enable them, in
  a trusted workspace, once you've agreed to a prompt naming the project and
  location. Nothing is sent otherwise.

### Added

- **Dry runs** (`bigquerySQLFormatter.bigquery.dryRun.enabled`): check a file or
  selection against BigQuery without running it. Syntax errors, unknown tables
  or columns and permission problems appear as diagnostics, and the status bar
  shows the estimated bytes processed.
  - Runs on save, or only from the **BigQuery SQL: Dry Run Current File** and
    **Dry Run Selection** commands (`dryRun.trigger`: `onSave` or `onDemand`).
  - Shows an estimated cost when you set `dryRun.costPerTiB`.
  - Query parameters (`@name`, `?`) are treated as NULL unless you set typed
    values in `dryRun.parameters`.
  - Scripts are checked as a whole; statements inside `IF`, `LOOP` or `BEGIN`
    blocks aren't included in the byte estimate. BigQuery reports one error at a
    time. Dataform and dbt template files are skipped.
- **Schema completions and hover** (`bigquerySQLFormatter.bigquery.schema.enabled`):
  complete dataset, table, view, column and nested STRUCT field names, and hover
  for table and column details (type, description, row count, size,
  partitioning and clustering).
  - Uses only free BigQuery metadata calls, never queries. Results are cached in
    memory (`schema.cacheTtlMinutes`, default 60); use **BigQuery SQL: Refresh
    Schema Cache** to reload.
  - Inserted names keep their exact case and only get backticks where BigQuery
    requires them. CP02 isn't schema-aware, so a mixed-case column such as
    `CustomerID` can still get a casing warning.
- Shared BigQuery settings: `projectId`, `location`, `defaultDataset`,
  `timeoutMs` and `quotaProjectId` (only needed when your credentials bill a
  different project). These can only be set in user or workspace settings.
- **BigQuery SQL: BigQuery Actions**, **Retry BigQuery Connection** and **Reset
  BigQuery Consent** commands, a status bar item, and a **BigQuery SQL
  Formatter: BigQuery** output channel that logs request metadata only, never
  query text or credentials.
- Clear messages for missing credentials, permission and API-enablement errors,
  and location mismatches.
- BigQuery settings in `.bqsqlformatter.json` are ignored with a warning, so a
  repository can't turn these features on; the file's rule settings still apply.

### Fixed

- Diagnostics no longer disappear while you type an unfinished query such as
  `select * f`. LT02 and LT13 could report an invalid position, which made VS
  Code drop every diagnostic in the file.
- LT02 no longer damages BigQuery scripts. Its **Update Indentation** quick fix
  could turn `declare n` into `declaren`, and formatting mis-spaced `SET`
  statements and indented `END`. Scripts using `DECLARE`, `SET` and
  `BEGIN … END` now format and Fix All without "non-converging rules" warnings.
- LT02 no longer writes parts of your SQL to the **BigQuery Server** output
  channel.

## 0.7.1 - 2026-10-31

### Fixed

- Fix Format Document, Format Selection, format-on-save and Fix All failing for
  the whole file when a single-line `JOIN ... ON` has more than one condition
  (for example `inner join b on f.a = b.a and f.c = b.c`). LT15 kept adding
  spaces before the comparison operators and never settled. LT15 now leaves
  comparison groups unchanged when their conditions start on the same line.
- If rule fixes conflict or never settle, formatting and Fix All now skip only
  the rules involved, apply the remaining fixes, and show a warning naming the
  skipped rules, instead of failing the whole document. Rules in a fix cycle are
  skipped; after ten consecutive passes that grow the text, or 100 passes in
  total, the rules still making changes are skipped. Settings and diagnostics
  are unaffected.
- Fix LT02 fix loops with aliases on the same line, incomplete comparisons and
  multiline string contents.
- Stop AM07 from repeatedly re-analysing an incomplete `WITH` clause.

## 0.7.0 - 2026-10-29

### Notable changes

- Four new structure rules are enabled by default, so existing SQL may report
  new warnings: ST02, ST03, ST04 and ST09. ST02, ST04 and ST09 also apply
  through quick fixes, Fix All, format-on-save and Format Document.

  - **ST09 reorders existing `JOIN ... ON` conditions** so the table that
    appears earlier in `FROM` comes first, mirroring `<`/`>` and `<=`/`>=`
    (`on b.a = f.a and b.c < f.c` becomes `on f.a = b.a and f.c > b.c`).
    Set `preferred_first_table_in_join_clause` to `later`, or disable ST09,
    to opt out.

  To opt out of the whole group, use `"groups": { "structure": false }`.

- Pipe queries (`|>`) and `FOR SYSTEM_TIME AS OF` now get RF01–RF06, AL01,
  AL02, AL04, AL05, AL06, AL08, AL09, AM04, AM05, AM06 and AM07. Existing pipe
  SQL may report new warnings and receive alias, `INNER JOIN` and reference
  fixes through quick fixes, Fix All and formatting. RF01 remains disabled by
  default. `MATCH_RECOGNIZE`, `GRAPH_TABLE` and pipe operators that aren't
  modelled yet are still skipped, without affecting the surrounding query.

### Added

- Add ST02 (`structure.simple_case`) to simplify single-`WHEN` searched `CASE`
  expressions to `COALESCE`, `NOT COALESCE` or the expression itself. Comments
  and non-deterministic expressions prevent the rewrite.
- Add ST03 (`structure.unused_cte`) to warn about CTEs that are never
  referenced where they're visible, including references inside pipe syntax and
  other new query syntax. Unused CTEs are faded in the editor; there's no
  automatic removal.
- Add ST04 (`structure.nested_case`) to flatten a `CASE` whose `ELSE` branch is
  another compatible `CASE`. Comments and non-deterministic simple-`CASE`
  operands prevent the rewrite.
- Add ST09 (`structure.join_condition_order`) with the
  `preferred_first_table_in_join_clause` option: `earlier` (default) or `later`.
  Comments inside a condition prevent the fix.
- Add LT90 (`layout.join_condition_parentheses`), a project-specific rule that
  wraps multiple `JOIN ... ON` conditions in parentheses. **Disabled by
  default**; enable it with `"LT90": { "enabled": true }`. Option
  `condition_policy`: `multiple` (default) or `mixed` (only unparenthesised
  `AND`/`OR` mixtures). Fixes keep comments and line endings and work together
  with LT02 and ST09. Codes 90–99 in each group are reserved for
  project-specific rules, so they never clash with SQLFluff codes.
- Pipe-stage support: pipe clauses, which names are visible after each stage,
  nested pipelines, output aliases, `JOIN ... USING` columns and temporal source
  aliases are now understood by the rules. Pipe placement and LF/CRLF/CR line
  endings are preserved; other layout and structure rules still skip pipe
  queries.

## 0.6.0 - 2026-10-28

### Notable changes

- Five new reference rules are enabled by default, so existing SQL may report
  new warnings:

  - RF02 flags unqualified columns in queries that read from more than one source.
  - RF03 flags inconsistently qualified columns in single-source queries.
  - RF04 flags keywords used as unquoted aliases.
  - RF05 flags spaces and special characters in backtick-quoted identifiers.
  - RF06 flags unnecessary backticks.

  RF03 and RF06 also apply through Fix All, format-on-save and Format Document.
  To opt out, disable individual rules or turn the group off with
  `"groups": { "references": false }`.

- Rules now skip only the query block that contains pipe syntax,
  `MATCH_RECOGNIZE`, `GRAPH_TABLE` or `FOR SYSTEM_TIME AS OF`, rather than the
  whole statement. The surrounding query, sibling CTEs and subqueries are linted,
  fixed and formatted again, so these statements may report new warnings.

### Added

- Add the `references` rule group and `RF` rule codes to editor settings and
  `.bqsqlformatter.json`.
- Support rules that are disabled by default and need an explicit
  `"enabled": true`. Exclusions, disabled groups and severity `off` still take
  precedence.
- Add RF01 (`references.from`) for qualifiers that don't match any table, alias,
  CTE, `UNNEST`/`WITH OFFSET` alias, table-valued function, DML target or outer
  query source. **Disabled by default**, because STRUCT field access such as
  `address.city` can look like an unknown qualifier. No automatic fix.
- Add RF02 (`references.qualification`) for unqualified columns in multi-source
  queries. STRUCT paths, `USING` columns, select-list aliases and `UNNEST`/
  `WITH OFFSET` values are handled. Options: `ignore_words` and
  `subqueries_ignore_external_references`. No automatic fix.
- Add RF03 (`references.consistent`) for consistent qualification in
  single-source queries, treating dotted references as STRUCT field access unless
  the first part is the source alias. Option `single_table_references`:
  `consistent` (default), `qualified` or `unqualified`. Quick fixes add or remove
  the qualifier, preserving table path spelling and line endings. Correlated and
  ambiguous references, wildcards and `UNNEST` value tables are left unchanged.
- Add RF04 (`references.keywords`) for keywords used as identifiers. Options:
  `unquoted_identifiers_policy` (default `aliases`), `quoted_identifiers_policy`
  (default `none`) and case-insensitive `ignore_words`. No automatic rename.
- Add RF05 (`references.special_chars`) for spaces and symbols in backtick-quoted
  identifiers. Dashed project IDs and `INFORMATION_SCHEMA` region qualifiers are
  allowed. Options: `quoted_identifiers_policy`, `allow_space_in_identifier`,
  `additional_allowed_characters` and `ignore_words`.
- Add RF06 (`references.quoting`) to remove unnecessary backticks from columns,
  field references, aliases and CTE names. Reserved words, leading digits and
  special characters keep their backticks. Table paths are skipped unless
  `check_table_paths` is enabled. Option: `ignore_words`.

### Fixed

- Fix All now repeats safe fixes until the result is stable, like formatting,
  so removing backticks (RF06) and re-casing the unquoted name (CP02) complete in
  one run.
- Keep quick fixes, Fix All and formatting out of skipped query blocks,
  including nested queries and after incremental edits.
- Don't add indentation for a missing `ON` clause on joins that use `USING`.

## 0.5.0 - 2026-10-27

### Notable changes

- Four new capitalisation rules (CP01, CP02, CP03, CP05) are enabled by default
  with the `lower` policy. Upper- or mixed-case SQL now reports warnings, and
  Format Document, format-on-save and Fix All lowercase keywords, identifiers,
  built-in function names and data types. Case-sensitive dataset, table and
  user-defined function names are preserved. To keep existing casing, set the rule's
  `capitalisation_policy` to `upper` or `consistent`, or turn the group off with
  `"groups": { "capitalisation": false }`.
- Rules that depend on SELECT clause structure skip statements that contain pipe
  syntax, `MATCH_RECOGNIZE`, `GRAPH_TABLE` or `FOR SYSTEM_TIME AS OF`, including
  an enclosing query when the new syntax is inside a CTE or subquery.
  CP01–CP05, CV01, CV02, CV04, CV05, CV13, LT01, LT12 and LT13 still check these
  statements.

### Added

- Configure rule behaviour with typed per-rule `options` in settings and
  `.bqsqlformatter.json`, with completion and validation in the editor. Project
  options override editor options field by field, and changes apply without
  reloading. Invalid options are reported and only that rule falls back to its
  defaults.
- Add a `capitalisation_policy` option to CP01–CP05: `lower` (default), `upper`
  or `consistent` (follow the first matching token in the file).
- Add CP01 for keyword capitalisation, including multi-word keywords and pipe
  operators.
- Add CP02 for unquoted identifier capitalisation: columns, field references,
  aliases and CTE names, including references to visible CTEs. Project, dataset
  and table names and quoted identifiers are left unchanged.
- Add CP03 for built-in function name capitalisation, including namespaced and
  `SAFE.`-prefixed built-ins from the generated catalog. User-defined functions
  and unknown calls are left unchanged.
- Add CP05 for data type capitalisation, including parameterised and nested
  types such as `numeric(10, 2)` and `array<struct<a int64>>`.
- Support GoogleSQL pipe syntax (`|>`), `MATCH_RECOGNIZE`, `GRAPH_TABLE` and
  `FOR SYSTEM_TIME AS OF` in highlighting and parsing, including nested pipe
  queries. Formatting and Fix All preserve these queries.
- Generate function completions and hover documentation for 492 functions from
  the BigQuery reference, including AI/ML, vector search and newer array and JSON
  functions. Completion is also triggered after a dot.

### Fixed

- Preserve case-sensitive dataset, table and user-defined function names in
  CP02/CP03 quick fixes, Fix All and formatting under every casing policy.
- Flag mixed-case boolean and null literals such as `True` and `Null` in CP04.
- Stop CP04 and CV05 fixes from changing `NULLIF` and identifiers that start
  with `NULL`.
- Split statements only at real terminators, not semicolons inside comments,
  strings or quoted identifiers, and handle several statements on one line.
- Keep highlighting correct inside nested constructs after zero-length
  whitespace matches.
- Match function completions and hover case-insensitively, and complete
  qualified names without duplicating the namespace.

## 0.4.0 - 2026-10-25

### Breaking changes

- Require Visual Studio Code 1.91 or newer.
- Move UNION modifier checks from CV12 to the new AM02 rule. Update rule
  configuration and `noqa` suppressions that refer to CV12 for UNION. CV12 still
  checks EXCEPT and INTERSECT.
- Report all style and best-practice rules as warnings by default. AL01, AL02,
  AL04, AL05, AL06, AL08, AM01, AM04, CP04, LT04, LT09, LT10, LT11, LT12, LT13,
  LT15, ST01 and ST08 previously reported errors. Set a rule's `severity` to
  `error` to restore the previous behaviour.

### Added

- Configure rules per resource with `bigquerySQLFormatter.rules`: enable or
  disable rules, set severity (`error`, `warning`, `information`, `hint`, `off`),
  exclude rules, and toggle rule groups. Disabled rules produce no diagnostics
  or fixes.
- Share project settings in `.bqsqlformatter.json`. The nearest file in the
  workspace folder overrides editor settings field by field, changes are applied
  without reloading, and invalid files are reported.
- Suppress rules for a file or region with `-- noqa: disable=CODE` and
  `-- noqa: enable=CODE`, including `all`.
- Support Format Document, Format Selection, and format-on-save for GoogleSQL by
  repeating enabled rule fixes until stable while preserving line endings.
- Add AM02 for explicit UNION modifiers.
- Add AM05 with quick fixes for explicit INNER JOIN clauses.
- Add AM06 for consistent named or positional GROUP BY/ORDER BY references.
- Add AM07 to compare statically known column counts across set-query branches.
- Add CV06 with fixes for attached statement terminators and newlines.
- Add LT07 with fixes for multiline CTE closing-bracket layout.
- Add LT08 with fixes for empty lines between CTEs and the main query.

### Changed

- Combine Fix All into one document-wide action
  (`source.fixAll.bigquerySQLFormatter`) with conflict-free edits, and keep
  individual quick fixes. The generic `source.fixAll` setting still applies it.
- Validate 250 ms after the latest edit and cancel superseded work, keeping the
  editor responsive in large files.
- Upgrade to version 10 of the Visual Studio Code language client and server.
- Focus the Marketplace readme on users; contributor guidance is now in
  [CONTRIBUTING.md](https://github.com/sean-conkie/BigQuerySQLFormatter-extension/blob/main/CONTRIBUTING.md).

### Fixed

- Prevent indentation fixes from deleting SQL tokens misidentified as whitespace.
- Publish diagnostics only for the current document version, so rapid edits no
  longer leave stale diagnostics.

## 0.3.0 - 2026-10-23

- Clear diagnostics and document caches on close.
- Parse `noqa` directives from actual line comments and match rule codes exactly.
- Respect resource-scoped settings and the configured diagnostic limit.
- Exclude strings, quoted identifiers, and comments from regular expression diagnostics.
- Replace Onigasm with the maintained Visual Studio Code Oniguruma engine.
- Correct diagnostic rule names and structure-rule documentation links.
- Limit default language registration to BigQuery-specific file extensions.
  Generic SQL files can opt in through explicit GoogleSQL file associations.
- Document the AL04 unique-table-alias rule.
- Bundle the client and server with esbuild and ship no `node_modules`.
- Enforce at least 80% branch coverage and expand directive and code-action tests.
- Modernize dependency checks, linting, packaging, and cross-platform Visual Studio Code tests.

## 0.2.3 - 2026-10-22

- Fix CV05 quick fixes for NULL inequality comparisons.
- Correct incremental parsing after multiline edits and normalize CRLF diagnostic
  positions while preserving line endings in quick fixes.
- Update `brace-expansion` to fix a high-severity vulnerability.
- Update dependencies and CI tooling.

Earlier releases are listed on the
[GitHub releases page](https://github.com/sean-conkie/BigQuerySQLFormatter-extension/releases).
