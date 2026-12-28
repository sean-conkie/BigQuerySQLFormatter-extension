/**
 * @fileoverview Test suite for AL08 module
 */

import { expect } from 'chai';
import { defaultSettings } from '../../../../settings';
import { UniqueColumn } from '../../../../linter/rules/aliasing/AL08';
import { type FileMap, Parser } from '../../../../linter/parser';
import { StatementAST } from '../../../../linter/parser/ast';

describe('UniqueColumn', () => {
  let instance: UniqueColumn;

  beforeEach(() => {
    instance = new UniqueColumn(defaultSettings, 0);
  });

  it('should return null when rule is disabled', () => {
    instance.enabled = false;
    const result = instance.evaluate({ 1: new StatementAST() } as FileMap);
    expect(result).to.be.null;
  });

  it('should return diagnostic when rule is enabled and as used', async () => {
    instance.enabled = true;

    const parser = new Parser();

    const result = instance.evaluate(
      await parser.parse({
        text: 'SELECT t.col1 as c\n       t.col2 as c\n FROM dataset.table t',
        uri: 'test.sql',
        languageId: 'sql',
        version: 0,
      }),
    );
    expect(result).to.deep.equal([
      {
        code: instance.diagnosticCode,
        codeDescription: { href: instance.diagnosticCodeDescription },
        message: instance.message,
        severity: instance.severity,
        range: {
          start: { line: 0, character: 7 },
          end: { line: 0, character: 18 },
        },
        source: instance.source,
      },
      {
        code: instance.diagnosticCode,
        codeDescription: { href: instance.diagnosticCodeDescription },
        message: instance.message,
        severity: instance.severity,
        range: {
          start: { line: 1, character: 7 },
          end: { line: 1, character: 18 },
        },
        source: instance.source,
      },
    ]);
  });

  it('should return null when rule is enabled but pattern does not match', async () => {
    instance.enabled = true;

    const parser = new Parser();

    const result = instance.evaluate(
      await parser.parse({
        text: 'SELECT t.col1 as c\n       t.col2 as c2\n FROM dataset.table t',
        uri: 'test.sql',
        languageId: 'sql',
        version: 0,
      }),
    );
    expect(result).to.be.null;
  });
});

describe('UniqueColumn multi-line triple-quoted strings', () => {
  let instance: UniqueColumn;

  beforeEach(() => {
    instance = new UniqueColumn(defaultSettings, 0);
  });

  const evaluate = async (text: string) => {
    instance.enabled = true;
    const parser = new Parser();
    return instance.evaluate(await parser.parse({ text, uri: 'test.sql', languageId: 'sql', version: 0 }));
  };

  it('does not report pieces of a multi-line triple-single-quoted string with AS alias', async () => {
    expect(await evaluate("SELECT '''a\nb\nc''' AS x FROM t")).to.be.null;
  });

  it('does not report pieces of a multi-line triple-double-quoted string with AS alias', async () => {
    expect(await evaluate('SELECT """a\nb\nc""" AS x FROM t')).to.be.null;
  });

  it('does not report pieces of a multi-line triple-quoted string with bare alias', async () => {
    expect(await evaluate("SELECT '''a\nb\nc''' x FROM t")).to.be.null;
  });

  it('treats an unaliased multi-line triple-quoted string as one column', async () => {
    expect(await evaluate("SELECT '''a\nb\nc''' FROM t")).to.be.null;
  });

  it('does not consume the following column after an unaliased multi-line string', async () => {
    expect(await evaluate("SELECT '''a\nb\nc''', y FROM t")).to.be.null;
  });

  it('reports a multi-line string alias duplicated by another column once per column', async () => {
    const result = await evaluate("SELECT '''a\nb\nc''' AS x, x FROM t");
    expect(result).to.have.lengthOf(2);
    expect(result?.[0].range.start.line).to.equal(0);
    expect(result?.[0].range.end.line).to.equal(2);
  });

  it('reports a bare multi-line string alias duplicated by another column', async () => {
    expect(await evaluate("SELECT '''a\nb''' x, x FROM t")).to.have.lengthOf(2);
  });

  it('reports an unaliased multi-line string duplicated by another unnamed column', async () => {
    expect(await evaluate("SELECT '''a\nb''', 'c' FROM t")).to.have.lengthOf(2);
  });

  it('handles an r-prefixed multi-line triple-quoted string', async () => {
    expect(await evaluate("SELECT r'''a\nb''' AS x FROM t")).to.be.null;
  });

  it('handles an R-prefixed multi-line triple-double-quoted string', async () => {
    expect(await evaluate('SELECT R"""a\nb""" AS x FROM t')).to.be.null;
  });

  it('handles a b-prefixed multi-line triple-quoted string', async () => {
    expect(await evaluate("SELECT b'''a\nb''' AS x FROM t")).to.be.null;
  });

  it('handles an rb-prefixed multi-line triple-double-quoted string', async () => {
    expect(await evaluate('SELECT rb"""a\nb""" AS x FROM t')).to.be.null;
  });

  it('handles a br-prefixed multi-line triple-quoted string', async () => {
    expect(await evaluate("SELECT br'''a\nb''' AS x FROM t")).to.be.null;
  });

  it('does not consume the following column after an unaliased prefixed string', async () => {
    expect(await evaluate("SELECT r'''a\nb''', y FROM t")).to.be.null;
  });

  it('emits no diagnostics for an unterminated triple-quoted string', async () => {
    expect(await evaluate("SELECT '''a\nb")).to.be.null;
  });

  it('emits no diagnostics for duplicate-looking lines inside an unterminated string', async () => {
    expect(await evaluate("SELECT '''a\nx, x\ny, y")).to.be.null;
  });

  it('ignores commas and alias-like text inside a multi-line string', async () => {
    expect(await evaluate("SELECT '''a, b AS x\nc, d AS x''' AS y FROM t")).to.be.null;
  });

  it('ignores single quotes inside a triple-single-quoted string', async () => {
    expect(await evaluate("SELECT '''it''s\nfine''' AS x FROM t")).to.be.null;
  });

  it('handles a closing delimiter on its own line', async () => {
    expect(await evaluate("SELECT '''a\nb\n''' AS x FROM t")).to.be.null;
  });

  it('handles two multi-line strings with distinct aliases', async () => {
    expect(await evaluate("SELECT '''a\nb''' AS x, '''c\nd''' AS y FROM t")).to.be.null;
  });

  it('reports two multi-line strings with the same alias', async () => {
    expect(await evaluate("SELECT '''a\nb''' AS x, '''c\nd''' AS x FROM t")).to.have.lengthOf(2);
  });

  it('still reports duplicated columns following a multi-line string', async () => {
    expect(await evaluate("SELECT '''a\nb''' AS x, y, y FROM t")).to.have.lengthOf(2);
  });
});
