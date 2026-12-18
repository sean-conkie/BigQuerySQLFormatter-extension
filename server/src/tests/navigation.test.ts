import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CancellationTokenSource,
  DefinitionRequest,
  DocumentSymbolRequest,
  FoldingRangeRequest,
  InitializeRequest,
  LSPErrorCodes,
  ReferencesRequest,
  type Position,
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { startTestServer } from './serverProcess';

describe('GoogleSQL code navigation', function () {
  this.timeout(15000);
  let server: ReturnType<typeof startTestServer>;
  const uri = pathToFileURL(join(__dirname, 'navigation.bqsql')).href;
  const textDocument = { uri };

  beforeEach(async () => {
    server = startTestServer();
    await server.connection.sendRequest(InitializeRequest.type, {
      processId: process.pid,
      capabilities: { textDocument: { documentSymbol: { hierarchicalDocumentSymbolSupport: true } } },
      rootUri: null,
    });
  });
  afterEach(async () => server.stop());

  async function open(text: string, languageId = 'googlesql') {
    const document = TextDocument.create(uri, languageId, 1, text);
    await server.connection.sendNotification('textDocument/didOpen', {
      textDocument: { uri, languageId, version: 1, text },
    });
    return document;
  }

  const symbols = () => server.connection.sendRequest(DocumentSymbolRequest.type, { textDocument });
  const folding = () => server.connection.sendRequest(FoldingRangeRequest.type, { textDocument });
  const definition = (position: Position) =>
    server.connection.sendRequest(DefinitionRequest.type, { textDocument, position });
  const references = (position: Position, includeDeclaration: boolean) =>
    server.connection.sendRequest(ReferencesRequest.type, { textDocument, position, context: { includeDeclaration } });
  const at = (line: number, character: number) => ({ line, character });

  it('resolves shadowed, quoted CTEs and aliases without leaking across statements, comments or literals', async () => {
    await open(
      [
        'WITH `Seed` AS (SELECT 1 AS id)',
        'SELECT s.id, (WITH seed AS (SELECT 2 AS id) SELECT id FROM `SEED`)',
        "FROM seed AS `S` JOIN seed j ON s.id = j.id AND 's.id' != '' -- s.id",
        ';',
        'SELECT s.id FROM seed;',
      ].join('\n'),
    );

    assert.deepEqual(await definition(at(1, 60)), { uri, range: { start: at(1, 19), end: at(1, 23) } });
    assert.deepEqual(await definition(at(2, 6)), { uri, range: { start: at(0, 5), end: at(0, 11) } });
    assert.deepEqual(await definition(at(1, 7)), { uri, range: { start: at(2, 13), end: at(2, 16) } });
    assert.deepEqual(await references(at(2, 13), true), [
      { uri, range: { start: at(1, 7), end: at(1, 8) } },
      { uri, range: { start: at(2, 13), end: at(2, 16) } },
      { uri, range: { start: at(2, 32), end: at(2, 33) } },
    ]);
    assert.equal((await references(at(2, 27), false))?.length, 1);
    for (const position of [at(2, 52), at(2, 65), at(4, 7), at(4, 17)]) {
      assert.equal(await definition(position), null);
    }
  });

  it('outlines script statements and folds statements, subqueries, CASE expressions and block comments', async () => {
    await open(
      [
        '/* description',
        '   still a comment */',
        'DECLARE x INT64;',
        'BEGIN',
        '  IF x = 1 THEN',
        '    WITH c AS (',
        '      SELECT CASE',
        '        WHEN TRUE THEN (SELECT',
        '          1)',
        '        ELSE 0 END AS id',
        '    )',
        '    SELECT * FROM c;',
        '  END IF;',
        'END;',
        'CREATE TEMP FUNCTION f(n INT64) AS (n);',
        'CREATE TABLE ds.t AS SELECT 1;',
        'MERGE ds.t USING ds.s ON FALSE WHEN NOT MATCHED THEN INSERT ROW;',
      ].join('\n'),
    );
    const result = await symbols();
    assert.deepEqual(
      result?.map((symbol) => symbol.name),
      ['DECLARE x', 'BEGIN', 'CREATE TEMP FUNCTION f', 'CREATE TABLE ds.t', 'MERGE ds.t'],
    );
    assert.deepEqual(
      result?.[1] &&
        'children' in result[1] &&
        result[1].children?.[0].children?.[0].children?.map((symbol) => symbol.name),
      ['c'],
    );
    assert.deepEqual(await definition(at(11, 18)), { uri, range: { start: at(5, 9), end: at(5, 10) } });
    const folds = await folding();
    for (const [start, end] of [
      [0, 1],
      [3, 13],
      [4, 12],
      [5, 10],
      [5, 11],
      [6, 9],
      [7, 8],
    ]) {
      assert.ok(
        folds?.some((range) => range.startLine === start && range.endLine === end),
        `${start}:${end}`,
      );
    }
    assert.equal(folds?.find((range) => range.startLine === 0)?.kind, 'comment');
  });

  it('tracks pipe alias lifetimes and skips unsupported and incomplete query blocks', async () => {
    await open(
      [
        'FROM ds.t',
        '|> AS `P`',
        '|> JOIN ds.s AS j ON p.id = j.id',
        '|> SELECT p.id',
        '|> WHERE p.id > 0;',
        'FROM ds.t',
        '|> AS q',
        '|> UNKNOWN q.id;',
        'SELECT (',
        '',
      ].join('\n'),
    );
    assert.deepEqual(
      (await symbols())?.map((symbol) => symbol.name),
      ['FROM', 'SELECT'],
    );
    assert.deepEqual(await definition(at(2, 21)), { uri, range: { start: at(1, 6), end: at(1, 9) } });
    assert.equal((await references(at(1, 7), false))?.length, 2);
    assert.equal(await definition(at(4, 9)), null);
    assert.equal(await definition(at(7, 11)), null);
    assert.ok(!(await folding())?.some((range) => range.startLine === 5));
  });

  it('uses the current snapshot after an edit and does not provide navigation for generic SQL', async () => {
    await open('SELECT * FROM ds.t a;');
    await server.connection.sendNotification('textDocument/didChange', {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: 'WITH c AS (SELECT 1) SELECT * FROM c;' }],
    });
    assert.deepEqual(await definition(at(0, 35)), { uri, range: { start: at(0, 5), end: at(0, 6) } });
    await server.connection.sendNotification('textDocument/didClose', { textDocument });
    await open('WITH c AS (SELECT 1) SELECT * FROM c;', 'sql');
    assert.deepEqual(await symbols(), []);
    assert.deepEqual(await folding(), []);
    assert.equal(await definition(at(0, 35)), null);
  });

  it('omits unsupported nested blocks without losing the enclosing statement or a sibling CTE', async () => {
    await open(
      [
        'WITH ok AS (SELECT 1 AS id), broken AS (',
        '  FROM ds.t AS t',
        '  |> UNKNOWN t.id',
        ')',
        'SELECT id FROM ok;',
      ].join('\n'),
    );
    assert.deepEqual(
      (await symbols())?.map((symbol) => symbol.name),
      ['SELECT'],
    );
    assert.deepEqual(await definition(at(4, 15)), { uri, range: { start: at(0, 5), end: at(0, 7) } });
    assert.equal(await definition(at(2, 13)), null);
    assert.ok(!(await folding())?.some((range) => range.startLine === 1));
  });

  it('honours cancellation while waiting for the debounced edit without cancelling validation', async () => {
    await open('SELECT 1;');
    await server.nextDiagnostics();
    await server.connection.sendNotification('textDocument/didChange', {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: 'WITH c AS (SELECT 1) SELECT * FROM c;' }],
    });
    const cancellation = new CancellationTokenSource();
    try {
      const request = server.connection.sendRequest(DocumentSymbolRequest.type, { textDocument }, cancellation.token);
      cancellation.cancel();
      await assert.rejects(request, { code: LSPErrorCodes.RequestCancelled });
      assert.equal((await server.nextDiagnostics()).version, 2);
      assert.deepEqual(await definition(at(0, 35)), { uri, range: { start: at(0, 5), end: at(0, 6) } });
    } finally {
      cancellation.dispose();
    }
  });

  it('pairs labelled and nested script blocks without folding BEGIN TRANSACTION as a block', async () => {
    await open(
      [
        'BEGIN TRANSACTION;',
        'CREATE OR REPLACE PROCEDURE ds.p()',
        'BEGIN',
        '  again: REPEAT',
        '    SELECT 1;',
        '  UNTIL TRUE END REPEAT again;',
        '  CASE 1',
        '    WHEN 1 THEN SELECT CASE WHEN TRUE THEN 1 END;',
        '    ELSE SELECT 2;',
        '  END CASE;',
        'END;',
        'COMMIT TRANSACTION;',
      ].join('\n'),
    );
    const result = await symbols();
    assert.deepEqual(
      result?.map((symbol) => symbol.name),
      ['BEGIN TRANSACTION', 'CREATE PROCEDURE ds.p', 'COMMIT TRANSACTION'],
    );
    assert.deepEqual(result?.[1] && 'children' in result[1] && result[1].children?.map((symbol) => symbol.name), [
      'REPEAT',
      'CASE',
    ]);
    assert.deepEqual(
      (await folding())?.map(({ startLine, endLine }) => [startLine, endLine]),
      [
        [1, 10],
        [3, 5],
        [6, 9],
      ],
    );
  });

  it('navigates and folds queries in scripting headers without exposing their aliases to the script body', async () => {
    await open(['FOR rec IN (', '  SELECT src.id FROM ds.t AS src', ') DO', '  SELECT src.id;', 'END FOR;'].join('\n'));
    assert.deepEqual(await definition(at(1, 10)), { uri, range: { start: at(1, 29), end: at(1, 32) } });
    assert.equal(await definition(at(3, 10)), null);
    assert.ok((await folding())?.some((range) => range.startLine === 0 && range.endLine === 2));
  });
});
