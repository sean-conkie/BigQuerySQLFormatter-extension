import { type Diagnostic, TextEdit } from 'vscode-languageserver/node';
import { quotedLiteralOptions, resolveOption } from '../../../ruleOptions';
import type { DocumentCache } from '../../parser/tokenCache';
import { SourceFixRule, type SourceToken } from '../source';

type Quote = "'" | '"';

function requote(content: string, from: Quote, to: Quote): string | undefined {
  let escapeDelta = 0;
  const replacement = content.replace(/\\[\s\S]|['"]/g, (part) => {
    if (part === `\\${from}`) {
      escapeDelta--;
      return from;
    }
    if (part === to) {
      escapeDelta++;
      return `\\${to}`;
    }
    return part;
  });
  return escapeDelta <= 0 ? replacement : undefined;
}

export class QuotedLiterals extends SourceFixRule {
  readonly name = 'quoted_literals';
  readonly code = 'CV10';
  readonly ruleGroup = 'convention';
  readonly message = 'Use the preferred quote style for this literal.';
  protected readonly fixTitle = 'Use preferred literal quotes';
  // Consistency is file-wide. The linter still rejects edits inside skipped blocks.
  protected readonly queryScoped = false;

  protected evaluateSource(tokens: SourceToken[], _cache: DocumentCache, uri: string): Diagnostic[] {
    const style = resolveOption(
      quotedLiteralOptions.preferred_quoted_literal_style,
      this.settings.rules?.CV10?.options?.preferred_quoted_literal_style,
    );
    let preferred: Quote | undefined = style === 'consistent' ? undefined : style === 'single_quotes' ? "'" : '"';
    const diagnostics: Diagnostic[] = [];

    for (const { literal, value, range } of tokens) {
      if (!literal) continue;
      const opening = /^(rb|br|r|b)?('''|"""|'|")/i.exec(value);
      if (!opening) continue;
      const [start, prefix = '', delimiter] = opening;
      if (value.length < start.length + delimiter.length || !value.endsWith(delimiter)) continue;
      const content = value.slice(start.length, -delimiter.length);
      const triple = delimiter.length === 3;
      // The source tokenizer also returns unfinished literals, including escaped final quotes.
      if (/(?:^|[^\\])(?:\\\\)*\\(?![\s\S])/.test(content) || (!triple && /[\r\n]/.test(content))) continue;

      const quote: Quote = delimiter.startsWith("'") ? "'" : '"';
      preferred ??= quote;
      if (quote === preferred) continue;
      const replacement =
        triple || /r/i.test(prefix)
          ? content.includes(preferred)
            ? undefined
            : content
          : requote(content, quote, preferred);
      if (replacement === undefined) continue;
      const newDelimiter = preferred.repeat(delimiter.length);
      diagnostics.push(
        this.diagnosticWithFix(range, uri, [
          TextEdit.replace(range, `${prefix}${newDelimiter}${replacement}${newDelimiter}`),
        ]),
      );
    }
    return diagnostics;
  }
}
