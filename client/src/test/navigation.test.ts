import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { activate, getDocUri } from './helper';

suite('GoogleSQL code navigation', () => {
  test('shows CTEs in the outline and jumps from a source to its declaration', async () => {
    const uri = getDocUri('navigation.bqsql');
    await activate(uri);
    try {
      const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
        'vscode.executeDocumentSymbolProvider',
        uri,
      );
      assert.deepEqual(
        symbols.map((symbol) => symbol.name),
        ['SELECT'],
      );
      assert.deepEqual(
        symbols[0].children.map((symbol) => symbol.name),
        ['input'],
      );

      const definitions = await vscode.commands.executeCommand<vscode.Location[]>(
        'vscode.executeDefinitionProvider',
        uri,
        new vscode.Position(4, 7),
      );
      assert.equal(definitions.length, 1);
      assert.equal(definitions[0].uri.toString(), uri.toString());
      assert.deepEqual(definitions[0].range, new vscode.Range(0, 5, 0, 10));

      const folds = await vscode.commands.executeCommand<vscode.FoldingRange[]>(
        'vscode.executeFoldingRangeProvider',
        uri,
      );
      assert.ok(folds.some((fold) => fold.start === 0 && fold.end === 4));
      const references = await vscode.commands.executeCommand<vscode.Location[]>(
        'vscode.executeReferenceProvider',
        uri,
        new vscode.Position(4, 15),
      );
      assert.ok(references.some((reference) => reference.range.start.isEqual(new vscode.Position(3, 7))));
    } finally {
      await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    }
  });
});
