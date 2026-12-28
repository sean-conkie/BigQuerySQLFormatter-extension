import type { ServerSettings } from '../../../settings';
import type { Diagnostic, Range } from 'vscode-languageserver/node';
import { ParserRule } from '../base';
import type { FileMap } from '../../parser';
import { ColumnAST } from '../../parser/ast';
import { excludeTokensWithMatchingScopes } from '../../parser/token';
import { sortTokens } from '../../parser/utils';
import { pipeAliasingDiagnostics } from './pipe';

type SelectColumn = NonNullable<FileMap[string]['columns']>[number];

const meaningfulTokens = (column: SelectColumn) =>
  sortTokens(
    excludeTokensWithMatchingScopes(column.tokens, [
      'punctuation.whitespace.leading.sql',
      'punctuation.separator.comma.sql',
    ]),
  );

const columnText = (column: SelectColumn): string =>
  meaningfulTokens(column)
    .map((token) => token.value)
    .join('');

const tripleQuotedOpening = (text: string): { delimiter: string; length: number } | null => {
  const match = /^(?:r|b|rb|br)?('''|""")/i.exec(text);
  return match ? { delimiter: match[1], length: match[0].length } : null;
};

const isStringPrefix = (text: string): boolean => /^(?:r|b|rb|br)$/i.test(text);

const aliasOnlyName = (column: SelectColumn): string | null => {
  const values = meaningfulTokens(column).map((token) => token.value);
  if (values.length === 2 && values[0].toLowerCase() === 'as') {
    return values[1];
  }
  if (values.length === 1 && column.alias != null) {
    return column.alias;
  }
  return null;
};

/**
 * The grammar tokenizes a multi-line triple-quoted literal as one segment per
 * line, so the parser produces a StringAST per piece (plus a ColumnAST for an
 * r/b/rb/br prefix and another for a trailing alias). Coalesce those pieces
 * back into a single select target so AL08 does not report each piece as a
 * separate unnamed (f01) column.
 */
const coalesceColumns = (columns: SelectColumn[]): [string, Range][] => {
  const columnsData: [string, Range][] = [];
  for (let index = 0; index < columns.length; index++) {
    const column = columns[index];
    const columnTokens = meaningfulTokens(column);
    if (columnTokens.length === 0) {
      continue;
    }
    let opening = tripleQuotedOpening(columnText(column));
    let pieceIndex = index;
    if (!opening && isStringPrefix(columnText(column)) && index + 1 < columns.length) {
      const nextOpening = tripleQuotedOpening(columnText(columns[index + 1]));
      if (nextOpening) {
        opening = nextOpening;
        pieceIndex = index + 1;
      }
    }
    if (!opening) {
      const range = {
        start: {
          line: columnTokens[0].lineNumber ?? 0,
          character: columnTokens[0].startIndex ?? 0,
        },
        end: {
          line: columnTokens[columnTokens.length - 1].lineNumber ?? 0,
          character: columnTokens[columnTokens.length - 1].endIndex ?? 0,
        },
      };
      let columnName: string | null = null;
      if (column instanceof ColumnAST) {
        columnName = column.alias == null ? column.column : column.alias;
      } else {
        columnName = column.alias == null ? 'f01' : column.alias;
      }
      if (columnName == null) {
        columnName = 'f01';
      }
      columnsData.push([columnName, range]);
      continue;
    }
    const { delimiter } = opening;
    let alias: string | null = column.alias ?? null;
    let lastTokens = meaningfulTokens(columns[pieceIndex]);
    alias ??= columns[pieceIndex].alias ?? null;
    let closed = columnText(columns[pieceIndex]).slice(opening.length).includes(delimiter);
    index = pieceIndex;
    while (!closed && index + 1 < columns.length) {
      index++;
      const pieceTokens = meaningfulTokens(columns[index]);
      if (pieceTokens.length > 0) {
        lastTokens = pieceTokens;
      }
      alias ??= columns[index].alias ?? null;
      closed = columnText(columns[index]).includes(delimiter);
    }
    if (!closed) {
      // Unterminated literal: everything remaining is string content, so
      // coalesce to the end and emit no target for it.
      break;
    }
    if (index + 1 < columns.length) {
      const trailingAlias = aliasOnlyName(columns[index + 1]);
      if (trailingAlias != null) {
        index++;
        alias = trailingAlias;
        lastTokens = meaningfulTokens(columns[index]);
      }
    }
    const lastToken = lastTokens[lastTokens.length - 1];
    const range = {
      start: {
        line: columnTokens[0].lineNumber ?? 0,
        character: columnTokens[0].startIndex ?? 0,
      },
      end: {
        line: lastToken.lineNumber ?? 0,
        character: (lastToken.startIndex ?? 0) + lastToken.value.length,
      },
    };
    columnsData.push([alias ?? 'f01', range]);
  }
  return columnsData;
};

export class UniqueColumn extends ParserRule {
  readonly is_fix_compatible: boolean = false;
  readonly name: string = 'unique_column';
  readonly code: string = 'AL08';
  readonly message: string = 'Column names should be unique.';
  readonly relatedInformation: string =
    'To avoid ambiguity, ensure that each column in the result set has a unique name.';
  readonly ruleGroup: string = 'aliasing';

  /**
   * Evaluates the given Abstract Syntax Tree (AST) to identify redundant aliases in column definitions.
   *
   * @param ast - The Abstract Syntax Tree (AST) representing the SQL file structure.
   * @param documentUri - The URI of the document being evaluated, or null if not applicable.
   * @returns An array of Diagnostic objects representing the errors found, or null if no errors are found or the rule is disabled.
   */
  evaluate(ast: FileMap, documentUri: string | null = null): Diagnostic[] | null {
    if (this.enabled === false) {
      return null;
    }
    const errors: Diagnostic[] = pipeAliasingDiagnostics(this, ast, documentUri);
    for (const i in ast) {
      if (!ast[i].columns) {
        continue;
      }
      const columnsData = coalesceColumns(ast[i].columns);
      // Identify duplicated columns
      const duplicatedColumns: string[] = [];
      columnsData.forEach(([columnName]) => {
        const columnRanges = columnsData.filter(([name]) => name === columnName).map(([, range]) => range);
        if (columnRanges.length > 1 && !duplicatedColumns.includes(columnName)) {
          duplicatedColumns.push(columnName);
          columnRanges.map((range) => errors.push(this.createDiagnostic(range, documentUri)));
        }
      });
    }
    return errors.length > 0 ? errors : null;
  }
}
