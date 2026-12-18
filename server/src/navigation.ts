import {
  type DocumentSymbol,
  type FoldingRange,
  FoldingRangeKind,
  type Position,
  type Range,
  SymbolKind,
  type CancellationToken,
} from 'vscode-languageserver/node';
import { checkCancellation, yieldToEventLoop } from './cancellation';
import type { ParsedDocument } from './linter/parser';
import { unsupportedQuery } from './linter/parser/pipe';
import { comparePositions, extendedQueryRanges } from './linter/parser/queryBlocks';
import { scriptStatements, statementHead, word } from './linter/parser/script';
import { columnReferences, referenceName } from './linter/rules/references/columns';
import { closingBracket, keyword, type SourceToken } from './linter/rules/source';
import { isIdentifier, QueryScopeResolver } from './linter/scope';

const objectKinds = new Set([
  'DATABASE',
  'SCHEMA',
  'TABLE',
  'VIEW',
  'FUNCTION',
  'PROCEDURE',
  'MODEL',
  'INDEX',
  'POLICY',
  'CAPACITY',
  'RESERVATION',
  'ASSIGNMENT',
  'CONNECTION',
]);
const objectModifiers = new Set([
  'TEMP',
  'TEMPORARY',
  'EXTERNAL',
  'MATERIALIZED',
  'SNAPSHOT',
  'TABLE',
  'SEARCH',
  'VECTOR',
  'ROW',
  'ACCESS',
]);

function statementName(tokens: SourceToken[], head: number, end: number, main: number) {
  const first = tokens[head];
  const type = word(first);
  let parts = [type === 'WITH' ? word(tokens[main]) || 'SELECT' : type || first.value];
  let kind: SymbolKind = SymbolKind.Module;
  let target = head + 1;
  if (['CREATE', 'ALTER', 'DROP', 'TRUNCATE'].includes(type)) {
    if (keyword(tokens[target], 'OR') && keyword(tokens[target + 1], 'REPLACE')) target += 2;
    while (target < end && objectModifiers.has(word(tokens[target]))) {
      if (keyword(tokens[target], 'TABLE') && !keyword(tokens[target + 1], 'FUNCTION')) break;
      parts.push(word(tokens[target++]));
    }
    const object = word(tokens[target]);
    if (!objectKinds.has(object)) return { name: parts.join(' '), kind, selectionRange: first.range };
    parts.push(object);
    kind = object === 'FUNCTION' || object === 'PROCEDURE' ? SymbolKind.Function : SymbolKind.Object;
    target++;
    while (['IF', 'NOT', 'EXISTS'].includes(word(tokens[target]))) target++;
  } else if (['INSERT', 'UPDATE', 'DELETE', 'MERGE', 'CALL', 'DECLARE', 'SET'].includes(type)) {
    if (['INTO', 'FROM'].includes(word(tokens[target]))) target++;
    if (type === 'DECLARE' || type === 'SET') kind = SymbolKind.Variable;
  } else {
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(type) && keyword(tokens[target], 'TRANSACTION'))
      parts = [type, 'TRANSACTION'];
    return { name: parts.join(' '), kind, selectionRange: first.range };
  }
  const name = tokens[target];
  if (target >= end || !isIdentifier(name)) return { name: parts.join(' '), kind, selectionRange: first.range };
  let last = target;
  while (last + 2 < end && ['.', '-'].includes(word(tokens[last + 1])) && isIdentifier(tokens[last + 2])) last += 2;
  parts.push(
    tokens
      .slice(target, last + 1)
      .map((token) => token.value)
      .join(''),
  );
  return { name: parts.join(' '), kind, selectionRange: { start: name.range.start, end: tokens[last].range.end } };
}

class Navigation {
  readonly symbols: DocumentSymbol[] = [];
  readonly folds: FoldingRange[] = [];
  private readonly queries: SourceToken[][] = [];
  private readonly skipped: Range[];
  private bindings?: Bindings;

  constructor(private readonly snapshot: ParsedDocument) {
    this.skipped = extendedQueryRanges(snapshot.ast, true, true);
  }

  private hidden = (token: SourceToken) => this.skipped.some((range) => contains(range, token.range.start));

  private fold(start: Position, end: Position, kind?: FoldingRangeKind) {
    if (start.line < end.line) {
      this.folds.push({
        startLine: start.line,
        startCharacter: start.character,
        endLine: end.line,
        endCharacter: end.character,
        kind,
      });
    }
  }

  async definition(position: Position, cancellation: CancellationToken) {
    const declaration = (await this.getBindings(cancellation)).declaration(position);
    return declaration ? { uri: this.snapshot.uri, range: declaration.range } : null;
  }

  async references(position: Position, includeDeclaration: boolean, cancellation: CancellationToken) {
    const bindings = await this.getBindings(cancellation);
    const declaration = bindings.declaration(position);
    if (!declaration) return [];
    const tokens = [...(bindings.uses.get(declaration) ?? [])];
    if (includeDeclaration) tokens.push(declaration);
    return tokens
      .sort((a, b) => comparePositions(a.range.start, b.range.start))
      .map((token) => ({ uri: this.snapshot.uri, range: token.range }));
  }

  async build(cancellation: CancellationToken) {
    const { source, blockComments } = this.snapshot;
    for (const comment of blockComments)
      if (!this.skipped.some((range) => contains(range, comment.start)))
        this.fold(comment.start, comment.end, FoldingRangeKind.Comment);

    let visited = 0;
    const pending = scriptStatements(source)
      .reverse()
      .map((statement) => ({ statement, siblings: this.symbols }));
    while (pending.length) {
      if (visited++ % 32 === 0) await yieldToEventLoop(cancellation);
      const { statement, siblings } = pending.pop()!;
      const { start, end, block } = statement;
      let head = statementHead(source, start);
      let stop = end - Number(keyword(source[end - 1], ';'));
      while (keyword(source[head], '(') && closingBracket(source, head) === stop - 1) {
        head++;
        stop--;
      }
      if (head >= stop || this.hidden(source[head])) continue;
      const tokens = source.slice(head, block?.headerEnd ?? stop);
      if (tokens.length && unsupportedQuery(tokens)) continue;
      const ctes = tokens.some((token) => keyword(token, 'WITH')) ? cteDefinitions(new QueryScopeResolver(tokens)) : [];
      const main = (ctes.filter((cte) => cte.scope.start === 0).at(-1)?.close ?? -1) + 1;
      const symbol: DocumentSymbol = {
        ...statementName(source, head, end, head + main),
        range: { start: source[start].range.start, end: source[end - 1].range.end },
        children: [],
      };
      siblings.push(symbol);
      this.fold(symbol.range.start, symbol.range.end);
      if (block) {
        for (let i = block.children.length - 1; i >= 0; i--) {
          pending.push({ statement: block.children[i], siblings: symbol.children! });
        }
      }
      this.queries.push(tokens);
      const cteBodies = new Set<number>();
      const parents: { close: number; children: DocumentSymbol[] }[] = [];
      for (const cte of ctes) {
        const declaration = tokens[cte.start];
        if (this.hidden(declaration)) continue;
        cteBodies.add(cte.open);
        const range = { start: declaration.range.start, end: tokens[cte.close].range.end };
        const child: DocumentSymbol = {
          name: declaration.value,
          kind: SymbolKind.Variable,
          range,
          selectionRange: declaration.range,
          children: [],
        };
        while (parents.length && parents.at(-1)!.close < cte.start) parents.pop();
        (parents.at(-1)?.children ?? symbol.children!).push(child);
        parents.push({ close: cte.close, children: child.children! });
      }
      this.queryFolds(tokens, cteBodies);
    }
    this.folds.sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine);
  }

  private async getBindings(cancellation: CancellationToken) {
    checkCancellation(cancellation);
    if (this.bindings) return this.bindings;
    const bindings = new Bindings();
    for (let i = 0; i < this.queries.length; i++) {
      if (i % 32 === 0) await yieldToEventLoop(cancellation);
      const tokens = this.queries[i];
      const resolver = new QueryScopeResolver(tokens);
      for (const cte of cteDefinitions(resolver)) {
        const declaration = tokens[cte.start];
        if (!this.hidden(declaration)) bindings.bind(declaration, declaration);
      }
      for (const scope of resolver.scopes) {
        if (scope.special) continue;
        const pipeAlias =
          scope.pipe?.kind === 'alias' || scope.pipe?.kind === 'relation' ? scope.pipe.alias : undefined;
        if (pipeAlias && !this.hidden(pipeAlias)) bindings.bind(pipeAlias, pipeAlias);
        for (const source of scope.sources) {
          if (source.aliasToken && !this.hidden(source.aliasToken)) bindings.bind(source.aliasToken, source.aliasToken);
          if (source.cte && bindings.occurrences.has(tokens[source.cte.start]) && !this.hidden(tokens[source.start]))
            bindings.bind(tokens[source.start], tokens[source.cte.start]);
        }
      }
      for (const { scope, tokens: path, parts } of columnReferences(tokens, this.snapshot.cache, resolver)) {
        const first = path[0];
        if (scope.special || this.hidden(first)) continue;
        const resolved = resolver.resolveSource(scope, parts[0])?.source;
        if (!resolved) continue;
        const declaration = resolved.aliasToken ?? (resolved.cte && tokens[resolved.cte.start]);
        if (!declaration || !bindings.occurrences.has(declaration)) continue;
        if (referenceName(declaration.value) === referenceName(first.value)) bindings.bind(first, declaration);
      }
    }
    checkCancellation(cancellation);
    bindings.sort();
    this.bindings = bindings;
    return bindings;
  }

  private queryFolds(tokens: SourceToken[], cteBodies: Set<number>) {
    const brackets: number[] = [];
    const cases: SourceToken[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      switch (word(token)) {
        case '(':
          brackets.push(i);
          break;
        case ')': {
          const open = brackets.pop();
          if (
            open !== undefined &&
            !this.hidden(tokens[open + 1]) &&
            (cteBodies.has(open) || ['SELECT', 'WITH', 'FROM'].includes(word(tokens[open + 1])))
          ) {
            this.fold(tokens[open].range.start, token.range.end);
          }
          break;
        }
        case 'CASE':
          cases.push(token);
          break;
        case 'END': {
          const start = cases.pop();
          if (start && !this.hidden(start)) this.fold(start.range.start, token.range.end);
          break;
        }
      }
    }
  }
}

function cteDefinitions(resolver: QueryScopeResolver) {
  return [...new Set(resolver.scopes.flatMap((scope) => scope.ctes))].sort((a, b) => a.start - b.start);
}

class Bindings {
  readonly occurrences = new Map<SourceToken, SourceToken>();
  readonly uses = new Map<SourceToken, SourceToken[]>();
  private sorted: SourceToken[] = [];

  bind(token: SourceToken, declaration: SourceToken) {
    if (this.occurrences.has(token)) return;
    this.occurrences.set(token, declaration);
    if (token === declaration) return;
    const uses = this.uses.get(declaration) ?? [];
    uses.push(token);
    this.uses.set(declaration, uses);
  }

  sort() {
    this.sorted = [...this.occurrences.keys()].sort((a, b) => comparePositions(a.range.start, b.range.start));
  }

  declaration(position: Position) {
    let low = 0;
    let high = this.sorted.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (comparePositions(this.sorted[middle].range.start, position) <= 0) low = middle + 1;
      else high = middle;
    }
    const token = this.sorted[low - 1];
    return token && comparePositions(position, token.range.end) < 0 ? this.occurrences.get(token) : undefined;
  }
}

function contains(range: Range, position: Position): boolean {
  return comparePositions(range.start, position) <= 0 && comparePositions(position, range.end) < 0;
}

const cache = new WeakMap<ParsedDocument, Navigation>();

export async function navigation(snapshot: ParsedDocument, token: CancellationToken) {
  checkCancellation(token);
  const cached = cache.get(snapshot);
  if (cached) return cached;
  const result = new Navigation(snapshot);
  await result.build(token);
  checkCancellation(token);
  cache.set(snapshot, result);
  return result;
}
