import { expect } from 'chai';
import { CodeActionKind } from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { formatDocument } from '../../../../formatting';
import { Linter, sourceFixAllKind } from '../../../../linter/linter';
import { globalTokenCache } from '../../../../linter/parser/tokenCache';
import { ruleRegistry } from '../../../../linter/rules/rules';
import { tokenizeSource } from '../../../../linter/rules/source';
import { defaultSettings, type ServerSettings } from '../../../../settings';

describe('CV10 quoted literals', () => {
  const uri = 'file:///cv10.bqsql';
  const settings: ServerSettings = {
    ...defaultSettings,
    rules: { exclude: ruleRegistry.map((Rule) => new Rule(defaultSettings, 0).code).filter((code) => code !== 'CV10') },
  };
  const document = (text: string) => TextDocument.create(uri, 'googlesql', 1, text);

  afterEach(() => globalTokenCache.delete(uri));

  async function check(text: string, configuration = settings) {
    const source = document(text);
    const linter = new Linter(configuration);
    try {
      const diagnostics = (await linter.verify({ uri, text, languageId: 'googlesql', version: 1 })).filter((entry) =>
        String(entry.code).startsWith('CV10:'),
      );
      const actions = await linter.createCodeActions({
        textDocument: { uri },
        range: { start: source.positionAt(0), end: source.positionAt(text.length) },
        context: { diagnostics },
      });
      const apply = (kind: string) =>
        TextDocument.applyEdits(
          source,
          actions
            .filter((action) => action.kind === kind && action.title !== 'Disable CV10 for this line.')
            .flatMap((action) => action.edit?.changes?.[uri] ?? []),
        );
      return { ranges: diagnostics.map(({ range }) => source.getText(range)), apply };
    } finally {
      linter.closeDocument(uri);
    }
  }

  function literalValues(text: string) {
    return tokenizeSource(text)
      .filter(({ literal, value }) => literal && !value.startsWith('`'))
      .map(({ value }) => {
        const [prefix, delimiter, content] = /^([rb]*)('''|"""|'|")([\s\S]*)\2$/i.exec(value)!.slice(1);
        const decoded = /r/i.test(prefix)
          ? content
          : content.replace(/\\(x[0-9a-f]{2}|u[0-9a-f]{4}|[n\\'"])/gi, (_, sequence: string) => {
              if (sequence.length > 1) return String.fromCodePoint(Number.parseInt(sequence.slice(1), 16));
              return sequence === 'n' ? '\n' : sequence;
            });
        return { prefix, decoded, escapes: [...content.matchAll(/\\[\s\S]/g)].length };
      });
  }

  for (const [text, fixed] of [
    [`select "abc", 'def', "it's", "";`, `select 'abc', 'def', "it's", '';`],
    [String.raw`select "\"it's\"", "a\\b\n\u0041";`, String.raw`select '"it\'s"', 'a\\b\n\u0041';`],
    [String.raw`select "a\'b\\", "a\\\"";`, String.raw`select 'a\'b\\', 'a\\"';`],
    [String.raw`select R"\d", B"\xFF", rB"\x40", Br"\w";`, String.raw`select R'\d', B'\xFF', rB'\x40', Br'\w';`],
    [`select B"""abc""", r"""a"b""", bR"""abc""";`, `select B'''abc''', r'''a"b''', bR'''abc''';`],
    [
      `select DATE "2026-01-02", JSON """{"key": "value"}""", FORMAT("%s", "value");`,
      `select DATE '2026-01-02', JSON '''{"key": "value"}''', FORMAT('%s', 'value');`,
    ],
    [`select "foo" /* separator */ R"bar", B"one" B"two";`, `select 'foo' /* separator */ R'bar', B'one' B'two';`],
  ]) {
    it(`preserves the literal values and never adds escapes: ${text}`, async () => {
      const { apply } = await check(text);
      const before = literalValues(text);
      for (const kind of [CodeActionKind.QuickFix, sourceFixAllKind]) {
        const result = apply(kind);
        expect(result).to.equal(fixed);
        const after = literalValues(result);
        expect(after).to.have.length(before.length);
        for (const [index, literal] of after.entries()) {
          expect(literal.prefix).to.equal(before[index].prefix);
          expect(literal.decoded).to.equal(before[index].decoded);
          expect(literal.escapes).to.be.at.most(before[index].escapes);
        }
      }
      expect((await check(fixed)).ranges).to.deep.equal([]);
    });
  }

  it('is enabled by default and highlights exactly the prefixed literal', async () => {
    expect((await check('select B"abc";', defaultSettings)).ranges).to.deep.equal(['B"abc"']);
    expect((await check('select B"abc";', { ...settings, rules: { CV10: { enabled: false } } })).ranges).to.deep.equal(
      [],
    );
  });

  it('handles double quotes and file-wide consistency in either direction', async () => {
    const options = (style: 'double_quotes' | 'consistent'): ServerSettings => ({
      ...settings,
      rules: { ...settings.rules, CV10: { options: { preferred_quoted_literal_style: style } } },
    });
    const text = `select 'one'; with q as (select "two" as n) select 'three' from q;`;
    expect((await check(text, options('double_quotes'))).apply(sourceFixAllKind)).to.equal(
      `select "one"; with q as (select "two" as n) select "three" from q;`,
    );
    expect((await check(text, options('consistent'))).apply(sourceFixAllKind)).to.equal(
      `select 'one'; with q as (select 'two' as n) select 'three' from q;`,
    );
    expect((await check(`select r"""one"""; select 'two';`, options('consistent'))).apply(sourceFixAllKind)).to.equal(
      `select r"""one"""; select "two";`,
    );
  });

  it('ignores comments, backticks, protected content and malformed literals', async () => {
    for (const text of [
      String.raw`select R"has'quote", """has'quote""", R"has\'quote", "has'quote";`,
      String.raw`select "unfinished\"`,
      `select "`,
      `select "multiline\nnon-triple";`,
      `select """unfinished""`,
    ]) {
      expect((await check(text)).ranges, text).to.deep.equal([]);
    }
    const text = 'select `keep"this`, "fix"; /* "keep" */ -- "keep"';
    const { ranges, apply } = await check(text);
    expect(ranges).to.deep.equal(['"fix"']);
    expect(apply(sourceFixAllKind)).to.equal('select `keep"this`, \'fix\'; /* "keep" */ -- "keep"');
  });

  it('honors inline and region noqa directives', async () => {
    const text = [
      'select "keep"; -- noqa',
      'select "keep"; -- noqa: CV10',
      '-- noqa: disable=CV10',
      'select "keep";',
      '-- noqa: enable=CV10',
      'select "fix";',
    ].join('\n');
    expect((await check(text)).ranges).to.deep.equal(['"fix"']);
  });

  it('fixes supported pipe stages without editing an unsupported nested query', async () => {
    const text = 'WITH q AS (FROM t |> FUTURE_OPERATOR "protected") FROM q |> SELECT FORMAT("%s", "fix");';
    const { ranges, apply } = await check(text);
    expect(ranges).to.deep.equal(['"%s"', '"fix"']);
    expect(apply(sourceFixAllKind)).to.equal(
      "WITH q AS (FROM t |> FUTURE_OPERATOR \"protected\") FROM q |> SELECT FORMAT('%s', 'fix');",
    );
  });

  for (const eol of ['\n', '\r\n', '\r']) {
    it(`preserves ${JSON.stringify(eol)} in multiline fixes and formatting`, async () => {
      const text = `select """first${eol}second""";${eol}`;
      const expected = `select '''first${eol}second''';${eol}`;
      expect((await check(text)).apply(sourceFixAllKind)).to.equal(expected);
      const source = document(text);
      expect(TextDocument.applyEdits(source, await formatDocument(source, settings))).to.equal(expected);
      expect(await formatDocument(document(expected), settings)).to.deep.equal([]);
    });
  }
});
