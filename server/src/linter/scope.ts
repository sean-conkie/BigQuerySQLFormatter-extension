import type { Range } from 'vscode-languageserver/node';
import {
  ArrayAST,
  CaseStatementAST,
  type Column,
  ColumnAST,
  ColumnFunctionAST,
  type ComparisonAST,
  ComparisonGroupAST,
  ObjectAST,
  OrderAST,
  StatementAST,
} from './parser/ast';
import { excludeTokensWithMatchingScopes } from './parser/token';
import { readCtes, type CommonTableExpression } from './rules/queries';
import { closingBracket, keyword, type SourceToken } from './rules/source';
import keywords from './keywords.json';
import { pipeClauses, unsupportedQuery, type PipeClause } from './parser/pipe';
import { specialSource, type SpecialTable } from './parser/specialSources';

export const identifierKey = (token: Pick<SourceToken, 'range'>) =>
  `${token.range.start.line}:${token.range.start.character}`;
export const isIdentifier = (token: SourceToken | undefined): token is SourceToken =>
  token !== undefined && (token.literal ? token.value.startsWith('`') : /^[a-z_][\w$]*$/i.test(token.value));
const unquote = (name: string) => name.replace(/^`|`$/g, '');
const normalize = (name: string) => unquote(name).toLowerCase();

export interface CteDefinition extends CommonTableExpression {
  scope: QueryScope;
}

export interface QuerySource {
  kind: 'table' | 'cte' | 'subquery' | 'unnest' | 'tvf' | 'dml-target' | 'pipe' | 'match-recognize' | 'graph-table';
  path: string[];
  alias?: string;
  explicitAlias: boolean;
  aliasToken?: SourceToken;
  offsetAlias?: string;
  start: number;
  end: number;
  range: Range;
  cte?: CteDefinition;
  special?: SpecialTable;
  outputColumns?: SourceToken[];
}

export interface QueryClause {
  kind: 'group' | 'order' | 'having' | 'qualify';
  start: number;
  end: number;
  expressionStart?: number;
}

export interface QueryScope {
  kind: 'query' | 'dml';
  cteBody: boolean;
  start: number;
  end: number;
  parent?: QueryScope;
  sources: QuerySource[];
  ctes: CteDefinition[];
  selectAliases: SourceToken[];
  usingColumns: SourceToken[];
  clauses: QueryClause[];
  pipe?: PipeClause;
  visibleAliases?: SourceToken[];
  special?: SpecialTable;
  qualifiers?: SourceToken[];
}

export interface ScopeStatement {
  start: number;
  end: number;
  status: 'supported' | 'unsupported';
  scopes: QueryScope[];
}

export type ReferenceClassification =
  | { kind: 'table-qualified'; source: QuerySource; correlated: boolean }
  | { kind: 'struct-field' }
  | { kind: 'unqualified' };

const clauseBoundary =
  /^(WHERE|GROUP|HAVING|QUALIFY|WINDOW|ORDER|LIMIT|UNION|EXCEPT|INTERSECT|SET|VALUES|WHEN|RETURNING)$/i;
const aliasBoundary =
  /^(AS|ON|USING|WITH|JOIN|INNER|LEFT|RIGHT|FULL|CROSS|OUTER|NATURAL|FOR|TABLESAMPLE|PIVOT|UNPIVOT|MATCH_RECOGNIZE|FROM|SELECT|BY|ASC|DESC|NULLS|END)$/i;
const reservedKeywords = new Set(keywords.reserved);
const canBeAlias = (token: SourceToken | undefined): token is SourceToken =>
  isIdentifier(token) &&
  (token.literal ||
    (!reservedKeywords.has(normalize(token.value)) &&
      !clauseBoundary.test(token.value) &&
      !aliasBoundary.test(token.value)));

/**
 * Source-level query scopes supplement the SELECT AST without inventing schemas
 * for table columns. In particular, a dotted path is not evidence of a table alias.
 */
export class QueryScopeResolver {
  readonly statements: ScopeStatement[] = [];
  readonly scopes: QueryScope[] = [];
  private readonly cteEnvironments: {
    start: number;
    end: number;
    ctes: CommonTableExpression[];
    recursive: boolean;
  }[] = [];
  private readonly cteDefinitions = new Map<number, CteDefinition>();
  private readonly unsupportedRegions: { start: number; end: number }[] = [];

  constructor(
    readonly tokens: SourceToken[],
    private readonly allowIncomplete = false,
  ) {
    const ends: number[] = [];
    const containers = new Map<number, number>();
    for (let i = tokens.length - 1; i >= 0; i--) {
      if (keyword(tokens[i], ';')) ends.splice(0, ends.length, i);
      if (keyword(tokens[i], ')')) ends.push(i);
      containers.set(i, ends.at(-1) ?? tokens.length);
      if (keyword(tokens[i], '(')) ends.pop();
    }
    for (let i = 0; i < tokens.length; i++) {
      if (keyword(tokens[i - 2], '|') && keyword(tokens[i - 1], '>')) continue;
      const ctes = readCtes(tokens, i);
      if (ctes.length) {
        this.cteEnvironments.push({
          start: i,
          end: containers.get(i)!,
          ctes,
          recursive: keyword(tokens[i + 1], 'RECURSIVE'),
        });
      }
    }
    let start = 0;
    for (let i = 0; i <= tokens.length; i++) {
      if (i !== tokens.length && !keyword(tokens[i], ';')) continue;
      if (start < i) {
        const statement: ScopeStatement = {
          start,
          end: i,
          status: 'supported',
          scopes: [],
        };
        this.statements.push(statement);
        this.readRegion(start, i, undefined, statement);
      }
      start = i + 1;
    }
  }

  scopeAt(index: number): QueryScope | undefined {
    if (this.unsupportedRegions.some((region) => index >= region.start && index < region.end)) return undefined;
    return this.scopes
      .filter((scope) => index >= scope.start && index < scope.end)
      .sort((a, b) => a.end - a.start - (b.end - b.start))[0];
  }

  visibleCtes(
    scope: QueryScope,
    index = scope.ctes.length ? scope.ctes[scope.ctes.length - 1].close + 1 : scope.start,
  ): CteDefinition[] {
    return this.visibleCteDefinitions(index).flatMap((cte) => {
      const definition = this.cteDefinitions.get(cte.start);
      return definition ? [definition] : [];
    });
  }

  private visibleCteDefinitions(index: number): CommonTableExpression[] {
    const environments = this.cteEnvironments
      .filter((environment) => index > environment.start && index < environment.end)
      .sort((a, b) => b.start - a.start);
    const definitions = new Map<string, CommonTableExpression>();
    for (const environment of environments) {
      for (const cte of environment.ctes) {
        if ((environment.recursive || index > cte.close) && !definitions.has(normalize(cte.name))) {
          definitions.set(normalize(cte.name), cte);
        }
      }
    }
    return [...definitions.values()];
  }

  unusedCtes(): CommonTableExpression[] {
    const definitions = this.cteEnvironments.flatMap((environment) => environment.ctes);
    const roles = this.identifierRoles().ctes;
    const used = new Set<number>();
    for (let i = 0; i < this.tokens.length; i++) {
      if (!roles.has(identifierKey(this.tokens[i]))) continue;
      if (definitions.some((cte) => cte.start === i)) continue;
      const definition = this.visibleCteDefinitions(i).find(
        (cte) => normalize(cte.name) === normalize(this.tokens[i].value),
      );
      if (definition && !(i > definition.open && i < definition.close)) used.add(definition.start);
    }
    return definitions.filter((cte) => !used.has(cte.start));
  }

  resolveSource(scope: QueryScope, name: string): { source: QuerySource; correlated: boolean } | undefined {
    for (
      let current: QueryScope | undefined = scope;
      current;
      current = current.cteBody ? current.parent?.parent : current.parent
    ) {
      const source =
        current.special?.kind === 'graph-table'
          ? undefined
          : current.sources.find(
              (candidate) =>
                (candidate.alias !== undefined && normalize(candidate.alias) === normalize(name)) ||
                (candidate.offsetAlias !== undefined && normalize(candidate.offsetAlias) === normalize(name)),
            );
      if (source) return { source, correlated: current !== scope };
      if (current.qualifiers?.some((token) => normalize(token.value) === normalize(name)) && current.sources[0])
        return { source: current.sources[0], correlated: current !== scope };
    }
    return undefined;
  }

  classifyReference(scope: QueryScope, parts: readonly string[]): ReferenceClassification {
    if (parts.length < 2) return { kind: 'unqualified' };
    const resolved = this.resolveSource(scope, parts[0]);
    return resolved ? { kind: 'table-qualified', ...resolved } : { kind: 'struct-field' };
  }

  identifierRoles(): {
    excluded: Set<string>;
    ctes: Map<string, SourceToken>;
    tables: Map<string, { token: SourceToken; first: boolean; dashed: boolean }>;
  } {
    const source = this.tokens;
    const excluded = new Set<string>();
    const ctes = new Map<string, SourceToken>();
    const tables = new Map<string, { token: SourceToken; first: boolean; dashed: boolean }>();
    for (const scope of this.scopes) {
      const special = scope.special;
      if (!special) continue;
      const expressions =
        special.kind === 'graph-table'
          ? special.columns
          : [...special.partitionBy, ...special.orderBy, ...special.measures];
      const visible = new Set(
        [
          ...expressions.flatMap((item) => item.expression),
          ...(special.kind === 'match-recognize' ? special.definitions.flatMap((item) => item.condition) : []),
        ].map(identifierKey),
      );
      for (let i = special.start; i <= special.close; i++)
        if (!visible.has(identifierKey(source[i]))) excluded.add(identifierKey(source[i]));
    }
    // Identifier casing remains safe for extended queries even though their
    // source scopes are unsupported. Keep lexical CTE visibility available.
    for (const environment of this.cteEnvironments) {
      for (const cte of environment.ctes) ctes.set(identifierKey(source[cte.start]), source[cte.start]);
    }
    const isCte = (index: number, name: string) =>
      this.visibleCteDefinitions(index).some((cte) => normalize(cte.name) === normalize(name));
    for (let i = 0; i < source.length; i++) {
      const start = i;
      if (!isIdentifier(source[i])) continue;
      while (keyword(source[i + 1], '.') && isIdentifier(source[i + 2])) i += 2;
      if (keyword(source[i + 1], '(') && !ctes.has(identifierKey(source[start]))) {
        for (let j = start; j <= i; j++) excluded.add(identifierKey(source[j]));
      }
    }
    const contexts = [{ from: false, extract: false }];
    let tableDefinition = false;
    for (let i = 0; i < source.length; i++) {
      const token = source[i];
      // Protect graph object paths even while an incomplete graph is being edited.
      if (keyword(token, 'GRAPH_TABLE') && keyword(source[i + 1], '(')) {
        for (let j = i + 2; j < source.length; j++) {
          if (!isIdentifier(source[j]) && !keyword(source[j], '.') && !keyword(source[j], '-')) break;
          if (keyword(source[j], 'MATCH')) break;
          excluded.add(identifierKey(source[j]));
        }
      }
      if (keyword(token, 'SELECT') || keyword(token, ';')) tableDefinition = false;
      if (keyword(token, 'TABLE')) tableDefinition = true;
      if (keyword(token, '(')) contexts.push({ from: false, extract: keyword(source[i - 1], 'EXTRACT') });
      if (keyword(token, ')') && contexts.length > 1) contexts.pop();
      const context = contexts[contexts.length - 1];
      if (
        /^(SELECT|WHERE|GROUP|HAVING|QUALIFY|ORDER|LIMIT|WINDOW|UNION|EXCEPT|INTERSECT|SET|VALUES|WHEN|;|\|)$/i.test(
          token.value,
        ) &&
        !token.literal
      )
        context.from = false;
      const relation =
        (keyword(token, 'FROM') && !context.extract && !keyword(source[i - 1], 'DISTINCT')) || keyword(token, 'JOIN');
      const target =
        /^(TABLE|VIEW|SCHEMA|DATABASE|MODEL|FUNCTION|PROCEDURE|INTO|INSERT|DELETE|MERGE|USING|REFERENCES)$/i.test(
          token.value,
        ) ||
        (tableDefinition && contexts.length === 1 && /^(CLONE|COPY|LIKE)$/i.test(token.value)) ||
        (keyword(token, 'TO') && keyword(source[i - 1], 'RENAME')) ||
        (keyword(token, 'UPDATE') && !keyword(source[i + 1], 'SET'));
      if (relation) context.from = true;
      if (token.literal || !(relation || target || (keyword(token, ',') && context.from))) continue;
      let start = i + 1;
      while (['IF', 'NOT', 'EXISTS'].some((word) => keyword(source[start], word))) start++;
      if (!isIdentifier(source[start])) continue;
      let end = start;
      while ((keyword(source[end + 1], '.') || keyword(source[end + 1], '-')) && isIdentifier(source[end + 2]))
        end += 2;
      if (
        (relation || keyword(token, ',') || keyword(token, 'USING')) &&
        start === end &&
        !keyword(source[end + 1], '(') &&
        isCte(start, source[start].value)
      ) {
        ctes.set(identifierKey(source[start]), source[start]);
      } else {
        for (let j = start; j <= end; j++) {
          excluded.add(identifierKey(source[j]));
          if (
            isIdentifier(source[j]) &&
            !['FUNCTION', 'PROCEDURE', 'SCHEMA', 'DATABASE', 'MODEL'].some((word) => keyword(token, word)) &&
            !((relation || keyword(token, ',')) && keyword(source[end + 1], '('))
          ) {
            tables.set(identifierKey(source[j]), {
              token: source[j],
              first: j === start,
              dashed: relation || keyword(token, ',') || keyword(token, 'TABLE'),
            });
          }
        }
      }
    }
    return { excluded, ctes, tables };
  }

  private readRegion(start: number, end: number, parent: QueryScope | undefined, statement: ScopeStatement): void {
    const tokens = this.tokens;
    const beginsQuery = ['WITH', 'SELECT', 'FROM', 'UPDATE', 'DELETE', 'MERGE', 'INSERT'].some((word) =>
      keyword(tokens[start], word),
    );
    if (!beginsQuery) {
      if (keyword(tokens[start], 'CREATE')) {
        const as = tokens.findIndex(
          (token, index) =>
            index > start &&
            index < end &&
            keyword(token, 'AS') &&
            ['SELECT', 'WITH', 'FROM'].some((word) => keyword(tokens[index + 1], word)),
        );
        if (as >= 0) {
          this.readRegion(as + 1, end, parent, statement);
          return;
        }
      }
      this.readNested(start, end, parent, statement);
      return;
    }
    if (unsupportedQuery(tokens, start, end, this.allowIncomplete)) {
      statement.status = 'unsupported';
      this.unsupportedRegions.push({ start, end });
      return;
    }
    const stages = pipeClauses(tokens, start, end, this.allowIncomplete);
    if (stages.length) {
      this.readPipeline(start, parent, statement, stages);
      return;
    }
    const ctes = this.cteEnvironments.find((environment) => environment.start === start)?.ctes ?? [];
    const main = ctes.length ? ctes[ctes.length - 1].close + 1 : start;
    const scope: QueryScope = {
      kind: ['UPDATE', 'DELETE', 'MERGE', 'INSERT'].some((word) => keyword(tokens[start], word)) ? 'dml' : 'query',
      cteBody: parent?.ctes.some((cte) => start > cte.open && end <= cte.close) ?? false,
      start,
      end,
      parent,
      sources: [],
      ctes: [],
      selectAliases: [],
      usingColumns: [],
      clauses: [],
    };
    scope.ctes = ctes.map((cte) => ({ ...cte, scope }));
    for (const cte of scope.ctes) this.cteDefinitions.set(cte.start, cte);
    this.scopes.push(scope);
    statement.scopes.push(scope);
    for (const cte of ctes) this.readRegion(cte.open + 1, cte.close, scope, statement);

    let from = false;
    let caseDepth = 0;
    let selectStart: number | undefined;
    const flushSelect = (stop: number) => {
      if (selectStart !== undefined) this.readSelectAliases(scope, selectStart, stop);
      selectStart = undefined;
    };
    for (let i = main; i < end; i++) {
      const token = tokens[i];
      if (keyword(token, 'CASE')) caseDepth++;
      if (keyword(token, 'END')) caseDepth = Math.max(0, caseDepth - 1);
      const boundary = caseDepth === 0 && !token.literal && clauseBoundary.test(token.value);
      const fromClause = caseDepth === 0 && keyword(token, 'FROM') && !keyword(tokens[i - 1], 'DISTINCT');
      if (scope.kind === 'dml' && keyword(token, 'WITH')) {
        this.readRegion(i, end, scope, statement);
        break;
      }
      if (
        ['UNION', 'EXCEPT', 'INTERSECT'].some((word) => keyword(token, word)) &&
        !(keyword(token, 'EXCEPT') && keyword(tokens[i + 1], '(') && !keyword(tokens[i + 2], 'SELECT'))
      ) {
        flushSelect(i);
        let next = i + 1;
        if (keyword(tokens[next], 'ALL') || keyword(tokens[next], 'DISTINCT')) next++;
        if (keyword(tokens[next], 'BY') && keyword(tokens[next + 1], 'NAME')) {
          next += 2;
          if (keyword(tokens[next], 'ON') && keyword(tokens[next + 1], '(')) {
            const close = closingBracket(tokens, next + 1);
            if (close >= 0) next = close + 1;
          }
        }
        // Set branches share the WITH environment, not each other's sources.
        scope.end = i;
        this.readRegion(next, end, parent, statement);
        return;
      }
      if (keyword(token, 'SELECT')) {
        if (scope.kind === 'dml') {
          this.readRegion(i, end, scope, statement);
          break;
        }
        selectStart = i + 1;
      }
      if (boundary || fromClause) flushSelect(i);
      if (boundary) from = false;
      if (
        ((keyword(token, 'GROUP') || keyword(token, 'ORDER')) &&
          keyword(tokens[i + 1], 'BY') &&
          !keyword(tokens[i + 2], 'ALL')) ||
        keyword(token, 'HAVING') ||
        keyword(token, 'QUALIFY')
      ) {
        let stop = i + 2;
        while (stop < end) {
          if (!tokens[stop].literal && clauseBoundary.test(tokens[stop].value)) break;
          if (keyword(tokens[stop], '(') || keyword(tokens[stop], '[')) {
            const close = closingBracket(tokens, stop);
            if (close < 0 || close >= end) break;
            stop = close;
          }
          stop++;
        }
        const kind = keyword(token, 'GROUP')
          ? 'group'
          : keyword(token, 'ORDER')
            ? 'order'
            : keyword(token, 'HAVING')
              ? 'having'
              : 'qualify';
        scope.clauses.push({ kind, start: i, end: stop });
      }
      if (keyword(token, 'USING') && keyword(tokens[i + 1], '(')) {
        const close = closingBracket(tokens, i + 1);
        if (close >= 0) scope.usingColumns.push(...tokens.slice(i + 2, close).filter(isIdentifier));
      }
      const relation = fromClause || keyword(token, 'JOIN') || (from && keyword(token, ','));
      const target =
        scope.kind === 'dml' &&
        ((i === start && ['UPDATE', 'DELETE', 'MERGE', 'INSERT'].some((word) => keyword(token, word))) ||
          (keyword(token, 'USING') && !keyword(tokens[i + 1], '(')));
      if (relation || target) {
        if (relation) from = true;
        let first = i + 1;
        if (keyword(tokens[first], 'INTO') || keyword(tokens[first], 'FROM')) first++;
        const source = this.readSource(first, end, scope, target && !keyword(token, 'USING'));
        if (source) {
          // DELETE FROM's target is also its FROM source.
          if (!scope.sources.some((existing) => existing.start === source.start)) scope.sources.push(source);
          if (source.special) {
            this.readNested(source.start, source.special.start, scope, statement);
            const inner = this.scopeAt(source.special.start + 2);
            if (source.special.kind === 'graph-table') {
              for (const item of source.special.columns) {
                const start = tokens.indexOf(item.expression[0]);
                if (start >= 0) this.readNested(start, start + item.expression.length, inner, statement);
              }
            } else this.readNested(source.special.start + 2, source.special.close, inner, statement);
            i = source.end - 1;
            continue;
          }
        }
      }
      if (keyword(token, '(') || keyword(token, '[')) {
        const close = closingBracket(tokens, i);
        if (close < 0 || close >= end) break;
        this.readRegion(i + 1, close, scope, statement);
        i = close;
      }
    }
    flushSelect(end);
  }

  private readPipeline(
    start: number,
    parent: QueryScope | undefined,
    statement: ScopeStatement,
    stages: PipeClause[],
  ): void {
    const tokens = this.tokens;
    const before = this.scopes.length;
    this.readRegion(start, stages[0].start, parent, statement);
    const input = this.scopes[before];
    if (!input) return;
    let sources = input.sources;
    let aliases = input.selectAliases;
    let using = input.usingColumns;
    const anonymous = (stage: PipeClause): QuerySource => ({
      kind: 'pipe',
      path: [],
      explicitAlias: false,
      start: stage.start,
      end: stage.end,
      range: { start: tokens[stage.start].range.start, end: tokens[stage.end - 1].range.end },
    });
    const main = input.ctes.at(-1)?.close;
    if (keyword(tokens[main === undefined ? start : main + 1], 'SELECT')) sources = [anonymous(stages[0])];
    for (const stage of stages) {
      const scope: QueryScope = {
        kind: 'query',
        cteBody: input.cteBody,
        start: stage.start,
        end: stage.end,
        parent,
        ctes: input.ctes,
        sources: [...sources],
        selectAliases: [],
        usingColumns: [...using],
        clauses: [],
        pipe: stage,
        visibleAliases: [...aliases],
      };
      this.scopes.push(scope);
      statement.scopes.push(scope);
      if (stage.kind === 'source') {
        const source = this.readSource(stage.body, stage.end, scope, false);
        stage.relation = source;
        if (stage.operator === 'CALL') {
          // A TVF replaces its input table; it is not an additional JOIN source.
          sources = source ? [{ ...source, alias: source.aliasToken ? source.alias : undefined }] : [anonymous(stage)];
          aliases = [];
          using = [];
        } else {
          if (source) scope.sources.push(source);
          scope.usingColumns.push(...stage.using);
          sources = scope.sources;
          using = scope.usingColumns;
        }
      } else if (stage.kind === 'alias') {
        const alias = stage.alias?.value.replace(/^`|`$/g, '');
        sources = [{ ...anonymous(stage), alias, aliasToken: stage.alias }];
        aliases = [];
      } else if (stage.kind === 'projection') {
        const output = [...stage.groupBy, ...stage.items].flatMap((item) => {
          const last = item.expression.at(-1);
          return item.alias ? [item.alias] : isIdentifier(last) ? [last] : [];
        });
        scope.selectAliases = output;
        if (stage.groupStart !== undefined)
          scope.clauses.push({
            kind: 'group',
            start: stage.groupStart,
            end: stage.end,
            expressionStart: stage.groupExpressionStart,
          });
        if (stage.operator === 'EXTEND') aliases = [...aliases, ...output];
        else {
          sources = [anonymous(stage)];
          aliases = output;
          using = [];
        }
      } else if (stage.kind === 'order') {
        scope.clauses.push({ kind: 'order', start: stage.body - 2, end: stage.end });
      } else if (stage.kind === 'columns') {
        if (stage.operator === 'SET')
          aliases = [...aliases, ...stage.items.flatMap((item) => (item.expression[0] ? [item.expression[0]] : []))];
        if (stage.operator === 'DROP' || stage.operator === 'RENAME') {
          const targets = stage.items.map((item) => normalize(item.expression[0]?.value ?? ''));
          aliases = aliases.filter((alias) => !targets.includes(normalize(alias.value)));
          if (stage.operator === 'RENAME')
            aliases.push(...stage.items.flatMap((item) => (item.alias ? [item.alias] : [])));
        }
      } else if (stage.kind === 'set' || (stage.kind === 'relation' && ['PIVOT', 'UNPIVOT'].includes(stage.operator))) {
        sources = [
          {
            ...anonymous(stage),
            alias: stage.kind === 'relation' ? stage.alias?.value.replace(/^`|`$/g, '') : undefined,
            aliasToken: stage.kind === 'relation' ? stage.alias : undefined,
          },
        ];
        aliases = [];
        using = [];
      }
      // Children inherit precisely the input visible to this stage, never a later stage.
      this.readNested(stage.body, stage.end, stage.kind === 'set' ? parent : scope, statement);
    }
  }

  private readNested(start: number, end: number, parent: QueryScope | undefined, statement: ScopeStatement): void {
    for (let i = start; i < end; i++) {
      if (!keyword(this.tokens[i], '(') && !keyword(this.tokens[i], '[')) continue;
      const close = closingBracket(this.tokens, i);
      if (close < 0 || close >= end) continue;
      this.readRegion(i + 1, close, parent, statement);
      i = close;
    }
  }

  private readSource(start: number, end: number, scope: QueryScope, target: boolean): QuerySource | undefined {
    const tokens = this.tokens;
    let cursor = start;
    let kind: QuerySource['kind'] = target ? 'dml-target' : 'table';
    const path: string[] = [];
    const graph = specialSource(tokens, start, end);
    if (graph?.kind === 'graph-table') {
      const source: QuerySource = {
        kind: 'graph-table',
        path: [],
        alias: graph.alias ? unquote(graph.alias.value) : undefined,
        aliasToken: graph.alias,
        explicitAlias: !!graph.as,
        start,
        end: graph.end,
        range: { start: tokens[start].range.start, end: tokens[graph.end - 1].range.end },
        special: graph,
        outputColumns: graph.outputColumns,
      };
      this.readSpecialScope(graph, scope, source);
      return source;
    }
    if (keyword(tokens[cursor], '(')) {
      const close = closingBracket(tokens, cursor);
      if (close < 0 || close >= end) return undefined;
      kind = 'subquery';
      cursor = close + 1;
    } else {
      if (!isIdentifier(tokens[cursor])) return undefined;
      path.push(...unquote(tokens[cursor++].value).split('.'));
      while (
        cursor + 1 < end &&
        (keyword(tokens[cursor], '.') || keyword(tokens[cursor], '-')) &&
        (isIdentifier(tokens[cursor + 1]) || /^\d+$/.test(tokens[cursor + 1].value))
      ) {
        if (keyword(tokens[cursor], '-')) path[path.length - 1] += `-${unquote(tokens[cursor + 1].value)}`;
        else path.push(unquote(tokens[cursor + 1].value));
        cursor += 2;
      }
      if (!target && keyword(tokens[cursor], '(')) {
        const close = closingBracket(tokens, cursor);
        if (close < 0 || close >= end) return undefined;
        kind = path.length === 1 && normalize(path[0]) === 'unnest' ? 'unnest' : 'tvf';
        cursor = close + 1;
      }
    }
    if (
      keyword(tokens[cursor], 'FOR') &&
      keyword(tokens[cursor + 1], 'SYSTEM_TIME') &&
      keyword(tokens[cursor + 2], 'AS') &&
      keyword(tokens[cursor + 3], 'OF')
    ) {
      cursor += 4;
      if (
        ['TIMESTAMP', 'DATE', 'DATETIME'].some((word) => keyword(tokens[cursor], word)) &&
        tokens[cursor + 1]?.literal
      ) {
        cursor += 2;
      } else {
        const expression = cursor;
        if (keyword(tokens[cursor], '@')) cursor++;
        if (isIdentifier(tokens[cursor])) {
          cursor++;
          while (keyword(tokens[cursor], '.') && isIdentifier(tokens[cursor + 1])) cursor += 2;
        }
        if (keyword(tokens[cursor], '(')) {
          const close = closingBracket(tokens, cursor);
          if (close >= 0 && close < end) cursor = close + 1;
        } else if (cursor === expression && tokens[cursor]) cursor++;
      }
    }
    const explicitAlias = keyword(tokens[cursor], 'AS');
    if (explicitAlias) cursor++;
    const aliasToken = tokens[cursor];
    let alias: string | undefined;
    if (canBeAlias(aliasToken)) {
      alias = unquote(aliasToken.value);
      cursor++;
    } else if (kind === 'table' || kind === 'dml-target' || kind === 'tvf') {
      alias = path.at(-1);
    }
    let offsetAlias: string | undefined;
    if (kind === 'unnest' && keyword(tokens[cursor], 'WITH') && keyword(tokens[cursor + 1], 'OFFSET')) {
      cursor += 2;
      if (keyword(tokens[cursor], 'AS')) cursor++;
      if (canBeAlias(tokens[cursor])) {
        offsetAlias = unquote(tokens[cursor++].value);
      } else offsetAlias = 'offset';
    }
    const cte =
      kind === 'table' && path.length === 1
        ? this.visibleCtes(scope, start).find((definition) => normalize(definition.name) === normalize(path[0]))
        : undefined;
    const source: QuerySource = {
      kind: cte ? 'cte' : kind,
      path,
      alias,
      explicitAlias,
      aliasToken: canBeAlias(aliasToken) ? aliasToken : undefined,
      offsetAlias,
      start,
      end: cursor,
      range: { start: tokens[start].range.start, end: tokens[cursor - 1].range.end },
      cte,
    };
    const match = specialSource(tokens, cursor, end);
    if (match?.kind === 'match-recognize') {
      this.readSpecialScope(match, scope, source);
      return {
        kind: 'match-recognize',
        path: [],
        alias: match.alias ? unquote(match.alias.value) : undefined,
        aliasToken: match.alias,
        explicitAlias: !!match.as,
        start,
        end: match.end,
        range: { start: tokens[start].range.start, end: tokens[match.end - 1].range.end },
        special: match,
        outputColumns: match.outputColumns,
      };
    }
    return source;
  }

  private readSpecialScope(special: SpecialTable, parent: QueryScope, input: QuerySource): void {
    const scope: QueryScope = {
      kind: 'query',
      cteBody: false,
      start: special.start + 2,
      end: special.close,
      parent: parent.parent,
      sources: [input],
      ctes: [],
      selectAliases: [],
      usingColumns: [],
      clauses: [],
      special,
      qualifiers: special.kind === 'graph-table' ? special.variables : special.definitions.map((item) => item.variable),
    };
    this.scopes.push(scope);
    this.statements.at(-1)!.scopes.push(scope);
  }

  private readSelectAliases(scope: QueryScope, start: number, end: number): void {
    let entry = start;
    for (let i = start; i <= end; i++) {
      if (keyword(this.tokens[i], '(') || keyword(this.tokens[i], '[')) {
        const close = closingBracket(this.tokens, i);
        if (close >= 0 && close < end) i = close;
      }
      if (i !== end && !keyword(this.tokens[i], ',')) continue;
      const last = this.tokens[i - 1];
      const path = this.tokens.slice(entry, i);
      if (keyword(path[0], 'DISTINCT') || keyword(path[0], 'ALL')) path.shift();
      const implicitPath =
        path.length % 2 === 1 &&
        path.every((token, index) => (index % 2 === 0 ? isIdentifier(token) : keyword(token, '.')));
      if (
        canBeAlias(last) &&
        (implicitPath ||
          keyword(this.tokens[i - 2], 'AS') ||
          (i - entry > 1 &&
            !['.', '+', '-', '*', '/', '=', '<', '>', '|', '&', '^'].some((word) =>
              keyword(this.tokens[i - 2], word),
            ) &&
            (this.tokens[i - 2].literal ||
              keyword(this.tokens[i - 2], 'END') ||
              !reservedKeywords.has(normalize(this.tokens[i - 2].value)))))
      )
        scope.selectAliases.push(last);
      entry = i + 1;
    }
  }
}

// These AST adapters deliberately retain the historical AL04/AL05 coverage and
// ranges. New reference rules use the richer source-level scopes above.
export function legacyTableSources(statement: StatementAST): { alias: string; range: Range }[] {
  return [statement.from, ...statement.joins.map((join) => join.source)].flatMap((source) => {
    if (!(source instanceof ObjectAST)) return [];
    const tokens = excludeTokensWithMatchingScopes(source.tokens, [
      'punctuation.whitespace.sql',
      'punctuation.whitespace.leading.sql',
      'punctuation.whitespace.trailing.sql',
      'keyword.from.sql',
      'keyword.join.sql',
    ]);
    if (!tokens.length) return [];
    return [
      {
        alias: source.alias ?? source.object ?? '',
        range: {
          start: { line: tokens[0].lineNumber ?? 0, character: tokens[0].startIndex ?? 0 },
          end: { line: tokens[tokens.length - 1].lineNumber ?? 0, character: tokens[tokens.length - 1].endIndex ?? 0 },
        },
      },
    ];
  });
}

export function* legacyColumnReferences(statement: StatementAST): Iterable<ColumnAST> {
  function* columnReferences(column: Column | OrderAST): Iterable<ColumnAST> {
    if (column instanceof ColumnAST) yield column;
    else if (column instanceof ColumnFunctionAST) {
      for (const parameter of column.parameters) yield* columnReferences(parameter);
      for (const partition of column.over?.partition ?? []) yield* columnReferences(partition);
      for (const order of column.over?.order ?? []) yield* columnReferences(order);
    } else if (column instanceof OrderAST && column.column) yield* columnReferences(column.column);
    else if (column instanceof CaseStatementAST) {
      for (const when of column.when) {
        if (when.when) yield* comparisonReferences(when.when);
        if (when.then) yield* columnReferences(when.then);
      }
      if (column.else) yield* columnReferences(column.else);
    }
  }
  function* comparisonReferences(comparison: ComparisonGroupAST | ComparisonAST): Iterable<ColumnAST> {
    if (comparison instanceof ComparisonGroupAST) {
      for (const child of comparison.comparisons) yield* comparisonReferences(child);
    } else {
      if (comparison.left && !(comparison.left instanceof ArrayAST)) yield* columnReferences(comparison.left);
      if (comparison.right && !(comparison.right instanceof ArrayAST)) yield* columnReferences(comparison.right);
    }
  }
  for (const column of statement.columns) yield* columnReferences(column);
  if (statement.from instanceof StatementAST) yield* legacyColumnReferences(statement.from);
  for (const join of statement.joins) {
    for (const comparison of join.on?.comparisons ?? []) yield* comparisonReferences(comparison);
  }
  for (const comparison of statement.where?.comparisons ?? []) yield* comparisonReferences(comparison);
  for (const column of statement.groupby) yield* columnReferences(column);
  for (const column of statement.orderby) yield* columnReferences(column);
}
