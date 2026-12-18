=====
Rules
=====

These rules aim to improve the readability and maintainability of code by ensuring that aliases are used correctly and consistently throughout the project.

Pipe and temporal query support
-------------------------------

Pipe queries and ``FOR SYSTEM_TIME AS OF`` support RF01-RF06, AL01, AL02, AL04,
AL05, AL06, AL08, AL09, AM04-AM07, LT02-LT04, LT06-LT11, LT15, LT90, LT91, ST01,
ST02, ST04, ST07-ST09, CV03, CV06, CV07, CV08, CV10 and CV12. RF01 and LT90 remain opt-in.
LT91 starts each pipe stage on a new line; LT02 indents its body.
Sources, output aliases and USING columns are resolved at each stage. Rules
without an equivalent construct do not apply: for example, AL01 does not remove
the mandatory AS in ``|> AS``, and AM04 does not flag multiplication or COUNT(*).

``MATCH_RECOGNIZE`` and ``GRAPH_TABLE`` support all aliasing, ambiguous and
reference rules. Pattern variables are valid qualifiers in MEASURES/DEFINE;
graph variables are valid in COLUMNS. The enclosing query sees the declared
output columns, not those internal variables. Graph names keep their exact
case, and the graph pattern (including WHERE) remains opaque. AL02/AL09 leave
specialist output aliases unchanged, and RF03 leaves internal qualification
unchanged. Other layout and structure rules remain deferred for these constructs.

Malformed specialist clauses and unmodelled operators such as pipe WITH remain
skipped in their own block and descendants. Enclosing traditional queries and
sibling blocks remain checked. CP01-CP05, CV01, CV02, CV04, CV05, CV13, LT01,
LT12 and LT13 remain safe throughout.
ST03 is an exception: unused CTE detection uses lexical visibility throughout
extended queries without changing their text.

.. _aliasing-rules:

----------------
Aliasing Rules
----------------

Aliasing rules are guidelines that help developers avoid common pitfalls when using aliases in SQL queries. They typically focus on the use of aliases for tables, columns, and expressions, helping developers avoid ambiguity and confusion in their queries.

.. toctree::
	:maxdepth: 1

	Rule: Always Use Implicit Aliases When Referencing Tables <aliasing/AL01>
	Rule: Do Not Use Explicit Aliasing (`AS`) When Aliasing Columns <aliasing/AL02>
	Rule: Table Aliases Should Be Unique <aliasing/AL04>
	Rule: All Columns Should Have a Table Alias <aliasing/AL05>
	Rule: Tables Must Use an Alias <aliasing/AL06>
	Rule: Column Names in the Query Should Be Unique <aliasing/AL08>
	Rule: Avoid Self-Aliasing Columns <aliasing/AL09>

.. _ambiguous-rules:

----------------
Ambiguous Rules
----------------

Ambiguous rules are guidelines that help developers avoid ambiguity and improve the clarity of their SQL queries. They typically focus on naming conventions, column references, and query structure, helping developers create more readable and maintainable code.

.. toctree::
	:maxdepth: 1

	Rule: Do Not Use `DISTINCT` with `GROUP BY` <ambiguous/AM01>
	Rule: Specify DISTINCT or ALL After UNION <ambiguous/AM02>
	Rule: Avoid Using `select *` <ambiguous/AM04>
	Rule: Use Explicit INNER JOIN <ambiguous/AM05>
	Rule: Use Consistent GROUP BY/ORDER BY References <ambiguous/AM06>
	Rule: Set Queries Must Select Matching Columns <ambiguous/AM07>

.. _capitalisation-rules:

--------------------
Capitalisation Rules
--------------------

Capitalisation rules are guidelines that help developers maintain consistent casing in their SQL queries. They typically focus on the capitalisation of keywords, identifiers, and literals, helping developers create more readable and uniform code.

.. toctree::
	:maxdepth: 1

	Rule: Consistent Keyword Capitalisation <capitalisation/CP01>
	Rule: Consistent Identifier Capitalisation <capitalisation/CP02>
	Rule: Consistent Function Capitalisation <capitalisation/CP03>
	Rule: Use Lowercase for Literal `null`/`true`/`false` Values <capitalisation/CP04>
	Rule: Consistent Data Type Capitalisation <capitalisation/CP05>

.. _convention-rules:

----------------
Convention Rules
----------------

Convention rules are guidelines that enforce consistent practices and coding patterns across a project. They typically focus on the structure, style, and efficiency of code, helping developers avoid anti-patterns and ensure that the project follows uniform conventions.

By applying convention rules, teams can create a more collaborative and coherent development environment where code is predictable, easier to review, and less error-prone.

.. toctree::
	:maxdepth: 1

	Rule: Use `!=` Not `<>` <convention/CV01>
	Rule: Use COALESCE Instead of IFNULL or NVL <convention/CV02>
	Rule: Select Statements Should Not Include a Trailing Comma <convention/CV03>
	Rule: Use `count(1)` to Express “Count Number of Rows” <convention/CV04>
	Rule: Comparisons with `NULL` Should Use `IS` or `IS NOT` <convention/CV05>
	Rule: End Statements with a Semicolon and Newline <convention/CV06>
	Rule: Statements Should Not Be Wrapped in Brackets <convention/CV07>
	Rule: Use LEFT join Instead of RIGHT join <convention/CV08>
	Rule: Use Consistent Quotes for Literals <convention/CV10>
	Rule: EXCEPT and INTERSECT Must Be Followed by DISTINCT <convention/CV12>
	Rule: Use Spaces for Indentation, Not Tabs <convention/CV13>

.. _layout-rules:

------------
Layout Rules
------------

Layout rules are guidelines that help developers maintain a consistent and readable structure in their SQL queries. They typically focus on indentation, spacing, and alignment, helping developers create code that is easier to understand and maintain.

.. toctree::
	:maxdepth: 1

	Rule: Delete Trailing Whitespace <layout/LT01>
	Rule: Columns Should Be Indented Consistently <layout/LT02>
	Rule: Operators Before or After Line Breaks <layout/LT03>
	Rule: Place Commas at the End of the Line <layout/LT04>
	Rule: Function Names Must Be Immediately Followed by Parentheses <layout/LT06>
	Rule: Put Multiline CTE Closing Brackets on a New Line <layout/LT07>
	Rule: Add a Blank Line After Each CTE <layout/LT08>
	Rule: Select Targets Should Be on Separate Lines <layout/LT09>
	Rule: select Modifiers Must Be on the Same Line as select <layout/LT10>
	Rule: UNION Operators Should Be Surrounded by Newlines <layout/LT11>
	Rule: SQL Files Must End with a Single Trailing Newline <layout/LT12>
	Rule: SQL Files Must Not Begin with Newlines or Whitespace <layout/LT13>
	Rule: Align Equal (`=`) Sign in Comparison Blocks <layout/LT15>
	Rule: Wrap JOIN Conditions (project-specific, disabled by default) <layout/LT90>
	Rule: Pipe Stages Start on New Lines (project-specific) <layout/LT91>

.. _references-rules:

----------------
References Rules
----------------

Reference rules check identifier naming and usage. RF01 is
disabled by default; the other reference rules are enabled by default.

.. toctree::
	:maxdepth: 1

	Rule: Known Source Qualifiers (disabled by default) <references/RF01>
	Rule: Qualify Multi-Source References <references/RF02>
	Rule: Consistent Single-Source References <references/RF03>
	Rule: Avoid Keywords as Identifiers <references/RF04>
	Rule: Avoid Special Characters in Identifiers <references/RF05>
	Rule: Remove Unnecessary Backticks <references/RF06>

.. _structure-rules:

---------------
Structure Rules
---------------

Structure rules are guidelines that help developers maintain a consistent and logical structure in their SQL queries. They typically focus on the organization of code, the use of control flow statements, and the handling of exceptions, helping developers create code that is easier to follow and debug.

.. toctree::
	:maxdepth: 1

	Rule: Do Not Specify Redundant `ELSE NULL` in a `CASE WHEN` Statement <structure/ST01>
	Rule: Simplify CASE Expressions <structure/ST02>
	Rule: Remove Unused CTEs <structure/ST03>
	Rule: Flatten Nested CASE Expressions <structure/ST04>
	Rule: Specify Join Keys Instead of Using `USING` <structure/ST07>
	Rule: Do Not Use `DISTINCT` with Parentheses <structure/ST08>
	Rule: Order JOIN Comparisons by Source <structure/ST09>
	