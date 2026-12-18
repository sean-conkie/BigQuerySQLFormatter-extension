import { isIdentifier } from '../scope';
import { closingBracket, keyword, type SourceToken } from '../rules/source';

export interface ScriptStatement {
  start: number;
  end: number;
  block?: { headerEnd: number; children: ScriptStatement[] };
}

const blockKinds = new Set(['BEGIN', 'IF', 'CASE', 'LOOP', 'WHILE', 'REPEAT', 'FOR']);

export function word(token: SourceToken | undefined): string {
  return token && !token.literal ? token.value.toUpperCase() : '';
}

export function statementHead(tokens: SourceToken[], start: number): number {
  return isIdentifier(tokens[start]) && keyword(tokens[start + 1], ':') ? start + 2 : start;
}

// The lint AST splits a script at semicolons. Group those statement boundaries
// for the outline without changing how rules see a script.
export function scriptStatements(tokens: SourceToken[]): ScriptStatement[] {
  const statements: ScriptStatement[] = [];
  const stack: { node: ScriptStatement; kind: string; children: ScriptStatement[] }[] = [];
  let start = 0;
  let header: 'THEN' | 'DO' | 'WHEN' | 'UNTIL' | undefined;
  let cases = 0;
  let opening = false;

  const siblings = () => stack.at(-1)?.children ?? statements;
  const open = (kind: string, index: number) => {
    const children: ScriptStatement[] = [];
    const node: ScriptStatement = { start, end: tokens.length, block: { headerEnd: index + 1, children } };
    siblings().push(node);
    stack.push({ node, kind, children });
    start = index + 1;
    header = kind === 'IF' ? 'THEN' : kind === 'WHILE' || kind === 'FOR' ? 'DO' : kind === 'CASE' ? 'WHEN' : undefined;
    opening = header !== undefined;
  };
  for (let i = 0; i < tokens.length; i++) {
    const current = word(tokens[i]);
    if (current === '(' || current === '[') {
      const end = closingBracket(tokens, i);
      if (end >= 0) i = end;
      continue;
    }
    if (current === ';') {
      if (start < i && !header) siblings().push({ start, end: i + 1 });
      start = i + 1;
      header = undefined;
      cases = 0;
      opening = false;
      continue;
    }
    const frame = stack.at(-1);
    if (header) {
      if (current === 'CASE') cases++;
      else if (current === 'END' && cases) cases--;
      else if (!cases && current === header) {
        start = i + 1;
        header = header === 'WHEN' ? 'THEN' : undefined;
        if (opening && !header && frame?.node.block) {
          frame.node.block.headerEnd = i;
          opening = false;
        }
      } else if (!cases && header === 'UNTIL' && current === 'END' && keyword(tokens[i + 1], 'REPEAT')) {
        start = i;
        header = undefined;
      }
      if (header || start !== i) continue;
    }
    if (i === start && isIdentifier(tokens[i]) && keyword(tokens[i + 1], ':')) {
      i++;
      continue;
    }
    if (i === statementHead(tokens, start)) {
      if (blockKinds.has(current) && !(current === 'BEGIN' && /^(TRANSACTION|WORK)$/.test(word(tokens[i + 1])))) {
        open(current, i);
        continue;
      }
      if (frame && current === 'END' && (frame.kind === 'BEGIN' || keyword(tokens[i + 1], frame.kind))) {
        while (i + 1 < tokens.length && !keyword(tokens[i], ';')) i++;
        frame.node.end = i + 1;
        stack.pop();
        start = i + 1;
        continue;
      }
      if (frame && ['ELSE', 'ELSEIF', 'EXCEPTION', 'UNTIL', 'WHEN'].includes(current)) {
        header = current === 'ELSE' ? undefined : current === 'UNTIL' ? 'UNTIL' : 'THEN';
        start = i + 1;
        continue;
      }
    }
    if (
      current === 'BEGIN' &&
      keyword(tokens[start], 'CREATE') &&
      (keyword(tokens[start + 1], 'PROCEDURE') ||
        (keyword(tokens[start + 1], 'OR') && keyword(tokens[start + 3], 'PROCEDURE')))
    ) {
      open('BEGIN', i);
    }
  }
  if (start < tokens.length && !header) siblings().push({ start, end: tokens.length });
  return statements;
}
