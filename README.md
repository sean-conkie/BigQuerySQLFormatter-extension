# BigQuery SQL Formatter

[![Documentation Status](https://readthedocs.org/projects/bigquerysqlformatter/badge/?version=latest)](https://bigquerysqlformatter.readthedocs.io/en/latest/?badge=latest)
[![Lint Code Base](https://github.com/sean-conkie/BigQuerySQLFormatter-extension/actions/workflows/super-linter.yml/badge.svg)](https://github.com/sean-conkie/BigQuerySQLFormatter-extension/actions/workflows/super-linter.yml)
[![CodeQL](https://github.com/sean-conkie/BigQuerySQLFormatter-extension/actions/workflows/codeql.yml/badge.svg)](https://github.com/sean-conkie/BigQuerySQLFormatter-extension/actions/workflows/codeql.yml)
[![Node.js Test](https://github.com/sean-conkie/BigQuerySQLFormatter-extension/actions/workflows/node.js.yml/badge.svg)](https://github.com/sean-conkie/BigQuerySQLFormatter-extension/actions/workflows/node.js.yml)
[![codecov](https://codecov.io/gh/sean-conkie/BigQuerySQLFormatter-extension/graph/badge.svg?token=ZOM3PNJ2SL)](https://codecov.io/gh/sean-conkie/BigQuerySQLFormatter-extension)

## Visual Studio Code extension providing BigQuery SQL syntax checking

The BigQuery SQL Formatter extension for Visual Studio Code provides syntax checking and formatting for BigQuery SQL
queries. This extension aims to enhance the development experience for users working with BigQuery by offering features
such as:

- Syntax Checking: Automatically checks the syntax of BigQuery SQL queries to ensure they are correct and conform to
  best practices.
- Formatting: Provides tools to format SQL queries according to predefined styles, making the code more readable and
  maintainable.
- Language Server Integration: Utilizes a language server to offer real-time feedback and suggestions as users write SQL
  queries.
- GoogleSQL Support: Checks BigQuery's SQL dialect, including BigQuery-specific query features.
- Best Practices Enforcement: Encourages the use of best practices in SQL query writing, such as preferring LEFT JOIN
  over RIGHT JOIN for better readability and maintainability.

This extension is particularly useful for developers and data analysts who frequently write and maintain BigQuery SQL
queries, providing them with tools to improve code quality and productivity.

Diagnostics update as you type, including after edits to multiline strings and
comments. Rules ignore SQL-like text inside strings, quoted identifiers, and
comments. Style and best-practice diagnostics default to warnings. Quick fixes
and formatting preserve your file's line endings; linting does not rewrite files.

## Installation

Install
[BigQuery SQL Formatter](https://marketplace.visualstudio.com/items?itemName=sean-conkie.bigquerysqlformatter)
from the Visual Studio Code Marketplace.
Requires Visual Studio Code 1.91 or newer. Open a BigQuery-specific file or
select **GoogleSQL** as the document language to start linting.

## Code navigation

The Outline, breadcrumbs and **Go to Symbol in Editor** show SQL statements
and their common table expressions (CTEs). Fold multiline statements,
subqueries, `CASE` expressions, script blocks and block comments. Use
**Go to Definition** or **Find All References** on local CTE names and table
aliases, including JOIN and pipe aliases. Navigation is offline; it does not
look up datasets, tables or functions in BigQuery.

## BigQuery integration

BigQuery access is **off by default**. Opt-in dry runs validate syntax, tables,
columns and permissions, and show estimated bytes processed without executing
or billing the query. Opt in to schema-aware completions and hover with
`bigquerySQLFormatter.bigquery.schema.enabled`.
Ordinary linting, formatting and built-in function completions remain offline.

### Settings and sign-in

Use Visual Studio Code user, workspace or workspace-folder settings, never
`.bqsqlformatter.json`. BigQuery keys in that file are ignored with a warning;
offline rule settings still apply. All settings below use the
`bigquerySQLFormatter.bigquery.` prefix.

| Setting                  | Default            | Purpose                                                |
| ------------------------ | ------------------ | ------------------------------------------------------ |
| `projectId`              | ADC/gcloud default | Billing project for API calls                          |
| `quotaProjectId`         | Unset              | Optional API/quota project; no quota header by default |
| `location`               | Unset              | Let BigQuery determine the location                    |
| `defaultDataset`         | Unset              | Resolve unqualified table names                        |
| `timeoutMs`              | `10000`            | Authentication and request deadline, including retries |
| `dryRun.enabled`         | `false`            | Opt in to the dry-run feature                          |
| `dryRun.trigger`         | `onSave`           | On save, or commands only with `onDemand`              |
| `dryRun.costPerTiB`      | Unset              | Optional estimated price; no hardcoded prices          |
| `dryRun.parameters`      | Unset              | Named scalar parameters, each with a type and value    |
| `schema.enabled`         | `false`            | Opt in to schema lookups                               |
| `schema.cacheTtlMinutes` | `60`               | In-memory metadata TTL in minutes                      |

### Schema completions and hover

After consent in a trusted workspace, schema completion suggests datasets and
tables after `FROM`, `JOIN` and DML targets; qualified paths (including backticks)
suggest datasets or tables. A single qualifier matching a dataset in the default
project is treated as a dataset; otherwise it is treated as an explicit project.
Columns come from sources visible in the current query scope, including correlated
queries, source aliases, nested STRUCT fields, and pipe stages. CTEs and subqueries
offer only statically named output columns, never guessed wildcard schemas.

Names retain their exact case, with backticks only where GoogleSQL requires them.
**CP02 is unchanged:** a mixed-case column such as `CustomerID` can still produce
its default casing warning. This does not make the SQL invalid; configure CP02's
severity or disable it if exact column casing is preferred.

Dataset details include location. Hover describes tables/views (type, description,
row count, bytes, partitioning, clustering and modification time when returned)
and columns (type, mode, nested fields and description). Function hover is unchanged.

Only `datasets.list`, `tables.list` and `tables.get` are used: no jobs, billed
queries, `INFORMATION_SCHEMA`, or project enumeration. Metadata is fetched lazily,
in pages of 50, with at most four requests per project. In-memory cache entries
expire after `schema.cacheTtlMinutes`; **BigQuery SQL: Refresh Schema Cache**
clears them immediately. Cache entries are shared across documents in the same
workspace consent scope, never across unconsented workspaces. Cross-project
consents are independent, so a query using multiple approved projects does not
re-prompt on every keystroke. Nothing is persisted to disk. Each completion waits at
most 500 ms per lookup, then marks its list incomplete while fetches, or a consent
prompt, finish in the background; keep typing (or press `Ctrl+Space`) to see the
results. Cancellation stops waiting without cancelling a fetch shared by other
completions. No schema lookups occur inside comments or strings. Disabled,
untrusted, declined or unavailable lookups fall back to offline functions. Failed
lookups are retried after 30 seconds, or straight away with **Refresh Schema Cache**.

Sign in using **Application Default Credentials (ADC)**:

```sh
gcloud auth application-default login
```

Alternatively, set `GOOGLE_APPLICATION_CREDENTIALS` in the extension host's
environment to your ADC/service-account or workload-identity configuration.
The Node-only client uses `google-auth-library` with the BigQuery OAuth scope.
Version 10 is retained for Visual Studio Code 1.91's Node 20 runtime; major dependency
updates are blocked until the compatibility work is completed.
The extension never writes credentials or tokens to settings, workspace state,
project files or logs; the authentication library manages tokens in memory.
If your ADC has no default project, set `bigquerySQLFormatter.bigquery.projectId`.
In SSH, containers and other remote workspaces, configure credentials and
environment variables where the extension host runs.

Enabling a feature checks credentials once in the background and caches the
result. Missing or expired credentials produce one sign-in notification. After fixing
the problem, run **BigQuery SQL: Retry BigQuery Connection** to allow another
notification/consent attempt on the next request.

### Consent, trust and privacy

Before the first BigQuery API call, a modal names the project and location
(including when location is automatic). Cross-project schema lookups also name
the billing project, and an optional quota project is also named. It explains the data sent:

- **Dry runs:** query text, sent to `jobs.insert` with `dryRun: true`; queries
  are not executed. Configured parameter values are also sent.
- **Schema completions:** dataset, table and column metadata lookups through
  `datasets.list`, `tables.list` and `tables.get`; no billed metadata queries.

Consent is stored only in Visual Studio Code workspace state and is isolated by workspace
folder. The modal appears again when the project or location changes, including
changes supplied by a trusted repository's Visual Studio Code settings. Run
**BigQuery SQL: Reset BigQuery Consent** to withdraw it and cancel active requests.
Changing `quotaProjectId` also requires renewed consent.

**Restricted Mode now supports offline linting and formatting.** All BigQuery
access is disabled in untrusted workspaces, even if a user setting enables it.
The BigQuery settings are declared restricted configurations.

When either feature is enabled, the status bar shows sign-in state, the active
project and the latest result for the active file. Click it to dry-run the current
file. **BigQuery SQL: BigQuery Actions** offers selection runs, retry, reset consent,
output and settings. **BigQuery SQL Formatter: BigQuery** logs only
operation, project, location, duration and status. It never logs query text,
schema content, API error bodies or tokens.

### Dry runs

Enable `bigquerySQLFormatter.bigquery.dryRun.enabled` in a trusted workspace.
By default, saving a GoogleSQL file runs a dry run after consent. Set
`dryRun.trigger` to `onDemand` for commands only:

- **BigQuery SQL: Dry Run Current File**
- **BigQuery SQL: Dry Run Selection** (requires a non-empty selection)

Each run sends the whole file or selection in one `jobs.insert` request with
`dryRun: true` and `useLegacySql: false`. Scripts are never split into statements:
`DECLARE`, `SET`, temporary tables/functions and `BEGIN ... END` retain their context.
DDL/DML are validated without creating or modifying data, but still check write
permissions. Script estimates exclude statements inside IF/LOOP/BEGIN blocks;
these can be reported as zero. Estimates are not a billing guarantee.

The status bar shows estimated bytes and, when `dryRun.costPerTiB` is set, an
estimated cost in your price's currency. There is no built-in currency or price.
Referenced table paths appear in the tooltip; historical `@timestamp` suffixes
are removed.

BigQuery reports **one error at a time: fix and re-run**. Errors have source
`BigQuery dry run` in Problems, separate from offline lint diagnostics, `noqa`,
Fix All and the problem limit. Selection positions are offset back into the file.
Position-less table/permission errors highlight the first matching table path,
otherwise the first statement's line. Editing or closing a file clears results
and cancels its pending request. New runs cancel older runs for that file;
configuration changes and consent reset also cancel requests and clear results.

Undeclared `@name` and `?` parameters are assumed untyped NULL by BigQuery.
The status bar warns that estimates may be low; `@@system` variables, strings
and comments do not count as parameters. Supply named scalar values when needed:

```json
{
  "bigquerySQLFormatter.bigquery.dryRun.parameters": {
    "name": { "type": "STRING", "value": "example" },
    "limit": { "type": "INT64", "value": "100" }
  }
}
```

Every configured parameter requires a type and explicit value (including an
explicit `null` if intended); ARRAY/STRUCT and declared positional parameters
are not supported. Keep precision-sensitive numbers as strings.
`LIMIT value should not be NULL` diagnostics point to this setting.
Dataform/dbt templates (`{{ ... }}`, `{% ... %}`, `${...}`, and SQLX config/JS
blocks) are skipped with a status note, including when a selection is requested.
These checks are token-based so template-like text in SQL strings/comments is safe.

See the [dry-run guide](https://bigquerysqlformatter.readthedocs.io/en/latest/bigquery/)
for details.

### Permissions and proxies

Grant only the permissions your features need:

- Dry runs: `bigquery.jobs.create` on the billing project and
  `bigquery.tables.getData` on referenced data, plus permissions required by
  referenced views/routines. `roles/bigquery.jobUser` and appropriately scoped
  `roles/bigquery.dataViewer` are common starting points, not mandatory roles.
- Metadata lookups: `bigquery.datasets.get`, `bigquery.tables.list` and
  `bigquery.tables.get` on the relevant datasets/tables, commonly granted through
  `roles/bigquery.metadataViewer`.
- An explicit quota project (or some impersonated-service-account setups):
  `serviceusage.services.use`, commonly granted through
  `roles/serviceusage.serviceUsageConsumer`, on that project. This role is not
  required merely because a billing project is configured.

Leave `quotaProjectId` unset unless you need a separate API/quota project.
The foundation sends `x-goog-user-project` only when it is explicitly set.
For `accessNotConfigured`, enable the BigQuery API in the credential's project
or configure an API-enabled quota project with the required service-usage
permission. A quota-project permission error names the missing role.
When a configured location produces BigQuery's misleading access-denied
response, the notification includes a location-mismatch hint.

Configure `http.proxy` and `http.proxyStrictSSL` in Visual Studio Code when needed.
All API calls use the auth client's `request()` (gaxios, node-fetch and Node
HTTPS), not global `fetch`. The
[integration spike](https://github.com/sean-conkie/BigQuerySQLFormatter-extension/issues/433)
verified Visual Studio Code proxy routing for API and ADC token calls on 1.91 and 1.144.
The underlying libraries can also use standard proxy environment variables.
Keep certificate verification enabled. TLS-intercepting corporate proxies,
including `http.proxyStrictSSL: false`, remain a documented manual check.

The BigQuery runtime is bundled separately and loaded only when a feature is
enabled. It is not imported by the language server. Dependency licenses are
generated into the packaged `dist/ThirdPartyNotices.txt`.

## Rules

See the [rule reference](https://bigquerysqlformatter.readthedocs.io/en/latest/rules/)
for all aliasing, ambiguous, capitalisation, convention, layout, references, and structure rules.
The `references` (RF) group checks identifier naming and usage. RF02 requires
source-qualified columns in multi-source queries, including STRUCT field paths.
Its `ignore_words` and `subqueries_ignore_external_references` options apply in
editor and project settings. RF03 enforces STRUCT-aware single-source consistency
with quick fixes, Fix All and formatting; `single_table_references` accepts
`consistent` (default), `qualified` or `unqualified`. RF04 is enabled by default
and warns about keywords used as unquoted aliases. Quoted names are accepted by
default; identifier policies and `ignore_words` are configurable.
RF05 checks quoted identifiers for special characters, with exceptions for
dashed project IDs and INFORMATION_SCHEMA region qualifiers. RF06 removes
unnecessary backticks from columns, aliases and CTE names. Both are enabled by
default; RF06 leaves table paths quoted unless `check_table_paths` is enabled.
The 0.4.0 rules add explicit UNION modifiers and INNER JOINs, consistent
GROUP BY/ORDER BY references, matching set-query column counts, statement
terminators, and CTE layout.

UNION modifier checks now use **AM02** instead of **CV12**. Move any UNION-specific
CV12 settings and `noqa` suppressions to AM02. CV12 continues checking EXCEPT and INTERSECT.

[CV10](https://bigquerysqlformatter.readthedocs.io/en/latest/rules/convention/CV10/)
prefers single quotes for string and bytes literals without adding escapes.
Set `rules.CV10.options.preferred_quoted_literal_style` to `double_quotes` or
`consistent` (match the first literal in the file) to change the preference.

### Pipe and temporal queries

Pipe queries (including FROM-only inputs) and `FOR SYSTEM_TIME AS OF` support
RF01-RF06, AL01, AL02, AL04, AL05, AL06, AL08, AL09, AM04, AM05, AM06, AM07,
LT02-LT04, LT06-LT11, LT15, LT90 (opt-in), LT91, ST01, ST02, ST04, ST07-ST09,
CV03, CV06, CV07, CV08, CV10 and CV12.
Checks follow each stage's visible table aliases, output aliases and JOIN USING
columns. RF01 remains disabled by default. Quick fixes, Fix All and formatting
preserve line endings. LT91 (enabled by default) puts every `|>` on its own line,
aligned with the opening FROM or first input token, including nested pipelines.
LT02 aligns wrapped select/grouping lists and WHERE conditions; continuation
clauses are three spaces under the stage. Pipe JOIN ON/USING lines use two
spaces, with wrapped predicates another two spaces in.
Disable stage placement with `"LT91": { "enabled": false }` in rule settings.

Pipe layout rule coverage:

| Rule       | Pipe construct                                                                   |
| ---------- | -------------------------------------------------------------------------------- |
| LT03       | Wrapped operators in any stage                                                   |
| LT04       | Comma position in SELECT, EXTEND, AGGREGATE and aggregate GROUP BY (diagnostics) |
| LT09       | Splits SELECT, EXTEND, AGGREGATE and aggregate GROUP BY targets onto new lines   |
| LT06       | Function calls in any stage; fixes remove whitespace, not comments               |
| LT07, LT08 | CTEs containing pipe queries, including a main FROM query                        |
| LT10       | Moves modifiers onto the pipe SELECT line unless a comment intervenes            |
| LT11       | LT91 owns pipe set stages; traditional UNION/INTERSECT/EXCEPT operands are fixed |
| LT15       | Multiline comparison alignment within each WHERE or JOIN ON stage                |
| LT90       | Parentheses around multiple JOIN ON conditions (disabled by default)             |

LT09 leaves same-line targets separated by comments unchanged.
AL05 qualifies columns only with one source in scope, unless RF03 requests
unqualified references; multiple-source ownership stays diagnostic-only.
LT15 leaves groups with shared-line conditions unchanged.

Pipe structure and convention rule coverage:

- ST01, ST02, ST04: CASE expressions in any stage.
- ST07: JOIN USING, including derived sources (diagnostics only).
- ST08: removes redundant SELECT DISTINCT parentheses around a single expression;
  preserves STRUCT tuples, scalar subqueries and larger expressions.
- ST09: JOIN ON operands ordered by input sources and earlier joined stages.
- CV03: trailing commas in SELECT, EXTEND and AGGREGATE projection lists.
- CV06: attached statement semicolons and a trailing newline.
- CV07: removes redundant brackets around whole statements, including scripts
  and pipe queries, without changing subqueries or set-operation operands.
- CV08: RIGHT [OUTER] JOIN (diagnostics only; changing the keyword changes results).
- CV10: consistent quote style for string and bytes literals.
- CV12: INTERSECT/EXCEPT require DISTINCT; UNION policy belongs to AM02.

ST09 follows each JOIN stage's visible sources, including an alias introduced by
`|> AS`. Projection and CALL stages reset the original source aliases. Fixes
swap entire operands and mirror inequalities; comments prevent operand fixes.
CV08 never rewrites pipe RIGHT joins automatically.

`MATCH_RECOGNIZE` and `GRAPH_TABLE` support all aliasing (AL), ambiguous (AM) and
references (RF) rules: pattern variables resolve in MEASURES and DEFINE, graph
variables in COLUMNS, and the enclosing query sees the declared output columns.
Graph names keep their exact case. Layout and structure rules, and unmodelled pipe
operators (such as pipe WITH), still skip their own block and descendants; enclosing
queries and sibling blocks continue to be checked. CP01-CP05, CV01, CV02, CV04,
CV05, CV13, ST03, LT01, LT12 and LT13 remain active throughout.

## Rule configuration

Formatting and Fix All retry without rules whose fixes cycle, grow text for ten
consecutive passes, or exceed 100 passes, preserving the fixes from the remaining rules. A warning and the
language server output list the skipped rule codes; this does not change your
rule configuration or suppress their diagnostics. Cycles skip all participating
rules; growth/pass limits skip rules repeatedly applying fixes in the last ten passes.

Configure rules in your Visual Studio Code user, workspace, or workspace-folder settings:

```json
{
  "bigquerySQLFormatter.rules": {
    "CV05": { "enabled": true, "severity": "error" },
    "LT02": { "enabled": false },
    "exclude": ["CV01"],
    "groups": { "capitalisation": false }
  }
}
```

Rules default to enabled with `warning` severity unless documented otherwise.
An opt-in rule with a disabled default requires an explicit `"enabled": true`;
setting a severity, options, or enabling its group is not sufficient. RF01 is
**Disabled by default** because schema-free checking cannot distinguish unknown
table qualifiers from STRUCT field access. Enable it with `"RF01": { "enabled": true }`.
Supported severities are
`error`, `warning`, `information`, `hint`, and `off`. Disabling a rule removes
its diagnostics and fixes, including fix-on-save. Exclusions, disabled groups,
and `off` take precedence over an individual `enabled: true` setting.
Group names are `aliasing`, `ambiguous`, `capitalisation`, `convention`, `layout`,
`references`, and `structure`. Use uppercase rule codes in configuration,
including the `RF` prefix for references rules.

Rules with declared style options accept an `options` object. For example:

```json
{
  "bigquerySQLFormatter.rules": {
    "CP04": { "options": { "capitalisation_policy": "upper" } }
  }
}
```

CP01 (keywords), CP02 (unquoted identifiers), CP03 (functions), CP04 (literals),
and CP05 (data types) accept
`lower` (the default), `upper`, or
`consistent`. `consistent` follows
the first matching token in the file; a mixed-case first token selects
lowercase. Strings, quoted identifiers, and comments are ignored. Group settings
remain boolean toggles, not shared option defaults.

Option declarations also support lists of strings, including RF04's
case-insensitive `ignore_words`. Lists must contain only strings; an empty list is valid. Project
lists replace the corresponding editor list rather than being concatenated.

For shared project settings, create `.bqsqlformatter.json`:

```json
{
  "maxNumberOfProblems": 100,
  "rules": {
    "CV05": { "severity": "error" },
    "LT02": { "enabled": false }
  }
}
```

The nearest config between the SQL file and its workspace-folder root overrides
Visual Studio Code settings field by field. Only that config is used; parent project configs
are not merged. Exclusion arrays replace rather than extend the editor list.
Multi-root workspaces remain isolated. Without a workspace, only the SQL file's
directory is checked. Settings and project-file changes revalidate open documents
automatically. Options use the same `rules.CODE.options` shape in project files,
and project values override individual option fields, retaining omitted editor
values. Invalid configuration produces a visible error. Unknown options or
invalid option values reset that rule's entire options object to its declared
defaults, without disabling other settings or rules.

SQL comments can suppress a line (`-- noqa` or `-- noqa: CV05, LT02`) or a
file/region (`-- noqa: disable=CV05, LT02` followed by `-- noqa: enable=CV05`).
Put a disable directive at the top for file-wide suppression; use `all` for all
rules. Enable directives cannot override configured-disabled rules.

See [Configuration](https://bigquerysqlformatter.readthedocs.io/en/latest/config/)
for precedence and examples.
Rule-specific style options and `.sqlfluff` compatibility are not yet supported.

## Configuration

### File associations

GoogleSQL activates automatically for `.bqsql`, `.bqddl`, and `.bqdml` files.
Generic `.sql`, `.ddl`, and `.dml` files are left to your other SQL extensions.
To enable BigQuery linting for them, select **GoogleSQL** from the language mode
picker or add explicit associations to your workspace's `.vscode/settings.json`:

```json
{
  "files.associations": {
    "*.sql": "googlesql",
    "*.ddl": "googlesql",
    "*.dml": "googlesql"
  }
}
```

Only documents in GoogleSQL language mode are linted. Existing associations to
the legacy `sql-bigquery` ID should be changed to `googlesql`.

`bigquerySQLFormatter.maxNumberOfProblems` defaults to 100 and limits published
diagnostics on both opening and editing a document, after `noqa` suppression.
Set it to 0 to hide diagnostics. Settings are resolved per document, including
for code actions, and changing configuration revalidates open documents.

### Format Document and Format Selection

Use **Format Document** or **Format Selection** in GoogleSQL language mode.
This extension is the default formatter for GoogleSQL unless you have chosen
another formatter. To enable formatting on save:

```json
{
  "[googlesql]": {
    "editor.defaultFormatter": "sean-conkie.bigquerysqlformatter",
    "editor.formatOnSave": true
  }
}
```

Formatting applies enabled, automatically fixable rules repeatedly until the
result is stable. It respects editor/project rule settings and `noqa` directives,
preserves line endings, and is not limited by `maxNumberOfProblems`.
Selection formatting only applies fixes wholly contained in the selection;
text outside it is unchanged. Rules without automatic fixes remain diagnostics.
Formatting uses the rules' existing styles and configured capitalisation policies;
custom indentation and comma-position options are not yet supported. Cycling fixes or more than
100 passes report an error without applying partial formatting.

### Fix All and fix on save

**Fix All** combines fixes across the whole document into one action, even when
only some diagnostics are visible. Like formatting, it repeats safe,
non-overlapping fixes until stable, including issues exposed by earlier fixes.
Individual quick fixes remain available.

As an alternative to formatting on save, add this to your `settings.json`:

```json
{
  "[googlesql]": {
    "editor.codeActionsOnSave": {
      "source.fixAll.bigquerySQLFormatter": "explicit"
    }
  }
}
```

The generic `"source.fixAll": "explicit"` setting also includes this extension.

### Disable Rules

Each lint diagnostic offers **Disable CODE for this line.** and
**Show documentation for CODE.** after any available fix. The disable action
adds the rule to an inline `noqa` directive on the diagnostic's starting line.
It is unavailable on lines with other line comments or ending inside an open
string, quoted identifier or block comment. These actions never run in Fix All
or formatting; documentation opens the rule's Read the Docs page in your browser.

#### In-line directive

To disable all rules for a line add comment `-- noqa`.
Directives are case-insensitive and accept zero or more spaces after `--`
(for example `--NOQA` or `--  noqa`). Only actual line comments are directives,
not text inside strings or block comments.

```sql
select case when cc.enddate is null then 1 else null end as is_current -- noqa
  from dataset.table cc;

```

<img width="523" alt="image" src="https://github.com/user-attachments/assets/536963df-f8f5-42b8-8554-205dfaaf6c9a">

To disable specific rules for a line add comment `-- noqa` followed by a comma separated list of rules.
Rule codes are matched exactly, ignoring case: `-- noqa: LT01, CV05` disables
only those rules, while `-- noqa: LT0` does not disable `LT01`.

```sql
select case when cc.enddate is null then 1 else null end as is_current -- noqa: ST01
  from dataset.table cc;

```

<img width="757" alt="image" src="https://github.com/user-attachments/assets/0bd8c99a-a0ae-44de-9c56-f0d9623d3dcc">

## Contributing

For development, testing, adding rules, and release guidance, see
[Contributing](https://github.com/sean-conkie/BigQuerySQLFormatter-extension/blob/main/CONTRIBUTING.md).
