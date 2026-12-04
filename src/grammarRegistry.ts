import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import * as vsctm from 'vscode-textmate';
import * as oniguruma from 'vscode-oniguruma';

interface ContributedGrammar {
  language?: string;
  scopeName?: string;
  path?: string;
  injectTo?: string[];
}

interface GrammarEntry {
  scopeName: string;
  filePath: string;
}

interface DocumentLineCache {
  version: number;
  languageId: string;
  states: vsctm.StateStack[];
}

export class GrammarRegistry {
  private registry: vsctm.Registry | null = null;
  private initPromise: Promise<void> | null = null;
  private readonly scopeToPath = new Map<string, string>();
  private readonly langToScope = new Map<string, string>();
  private readonly injections = new Map<string, string[]>();
  private readonly grammars = new Map<string, vsctm.IGrammar | null>();
  private readonly docCaches = new Map<string, DocumentLineCache>();

  constructor(private readonly extensionPath: string) {}

  private async ensureInitialized(): Promise<void> {
    if (this.registry) {
      return;
    }
    if (!this.initPromise) {
      this.initPromise = this.initialize();
    }
    return this.initPromise;
  }

  private async initialize(): Promise<void> {
    const wasmPath = path.join(this.extensionPath, 'dist', 'onig.wasm');
    const wasmBin = await fs.promises.readFile(wasmPath);
    await oniguruma.loadWASM(wasmBin.buffer.slice(wasmBin.byteOffset, wasmBin.byteOffset + wasmBin.byteLength));

    this.indexInstalledGrammars();

    this.registry = new vsctm.Registry({
      onigLib: Promise.resolve({
        createOnigScanner: (patterns: string[]) => new oniguruma.OnigScanner(patterns),
        createOnigString: (s: string) => new oniguruma.OnigString(s),
      }),
      loadGrammar: async (scopeName: string) => {
        const grammarPath = this.scopeToPath.get(scopeName);
        if (!grammarPath) {
          return null;
        }
        try {
          const content = await fs.promises.readFile(grammarPath, 'utf8');
          return vsctm.parseRawGrammar(content, grammarPath);
        } catch {
          return null;
        }
      },
      getInjections: (scopeName: string) => this.injections.get(scopeName),
    });
  }

  private indexInstalledGrammars(): void {
    this.scopeToPath.clear();
    this.langToScope.clear();
    this.injections.clear();

    for (const ext of vscode.extensions.all) {
      const grammars = ext.packageJSON?.contributes?.grammars as ContributedGrammar[] | undefined;
      if (!Array.isArray(grammars)) {
        continue;
      }
      for (const g of grammars) {
        if (!g.scopeName || !g.path) {
          continue;
        }
        const resolved = path.join(ext.extensionPath, g.path);
        const entry: GrammarEntry = { scopeName: g.scopeName, filePath: resolved };
        if (!this.scopeToPath.has(entry.scopeName)) {
          this.scopeToPath.set(entry.scopeName, entry.filePath);
        }
        if (g.language && !this.langToScope.has(g.language)) {
          this.langToScope.set(g.language, entry.scopeName);
        }
        if (Array.isArray(g.injectTo)) {
          for (const target of g.injectTo) {
            const list = this.injections.get(target) ?? [];
            if (!list.includes(entry.scopeName)) {
              list.push(entry.scopeName);
              this.injections.set(target, list);
            }
          }
        }
      }
    }
  }

  async getGrammarForLanguage(languageId: string): Promise<vsctm.IGrammar | null> {
    await this.ensureInitialized();
    const scopeName = this.langToScope.get(languageId);
    if (!scopeName || !this.registry) {
      return null;
    }
    if (this.grammars.has(scopeName)) {
      return this.grammars.get(scopeName) ?? null;
    }
    try {
      const grammar = await this.registry.loadGrammar(scopeName);
      this.grammars.set(scopeName, grammar);
      return grammar;
    } catch {
      this.grammars.set(scopeName, null);
      return null;
    }
  }

  invalidateDocument(uri: string, fromLine = 0): void {
    const cache = this.docCaches.get(uri);
    if (!cache) {
      return;
    }
    if (fromLine <= 0) {
      this.docCaches.delete(uri);
    } else if (fromLine < cache.states.length) {
      cache.states.length = fromLine;
      cache.version = -1;
    }
  }

  deleteDocument(uri: string): void {
    this.docCaches.delete(uri);
  }

  /**
   * Tokenizes lines [startLine..endLine] (inclusive), incrementally reusing
   * cached TextMate StateStacks for preceding lines so typing & scrolling
   * remain sub-millisecond.
   */
  async tokenizeRange(
    document: vscode.TextDocument,
    startLine: number,
    endLine: number,
  ): Promise<Map<number, readonly vsctm.IToken[]>> {
    const result = new Map<number, readonly vsctm.IToken[]>();
    const grammar = await this.getGrammarForLanguage(document.languageId);
    if (!grammar) {
      return result;
    }

    const uri = document.uri.toString();
    let cache = this.docCaches.get(uri);
    if (!cache || cache.languageId !== document.languageId) {
      cache = { version: document.version, languageId: document.languageId, states: [] };
      this.docCaches.set(uri, cache);
    }

    const clampedStart = Math.max(0, startLine);
    const clampedEnd = Math.min(document.lineCount - 1, endLine);

    // Advance cached line states up to clampedStart if needed
    let ruleStack: vsctm.StateStack =
      cache.states.length > 0 && clampedStart > 0
        ? cache.states[Math.min(clampedStart, cache.states.length) - 1]
        : vsctm.INITIAL;

    const firstUncached = Math.min(clampedStart, cache.states.length);
    for (let line = firstUncached; line < clampedStart; line++) {
      const text = document.lineAt(line).text;
      // Guard pathological single-line minified files
      if (text.length > 4000) {
        break;
      }
      const res = grammar.tokenizeLine(text, ruleStack);
      ruleStack = res.ruleStack;
      cache.states[line] = ruleStack;
    }

    if (clampedStart > 0 && cache.states[clampedStart - 1]) {
      ruleStack = cache.states[clampedStart - 1];
    }

    for (let line = clampedStart; line <= clampedEnd; line++) {
      const text = document.lineAt(line).text;
      if (text.length > 4000) {
        continue;
      }
      const res = grammar.tokenizeLine(text, ruleStack);
      ruleStack = res.ruleStack;
      cache.states[line] = ruleStack;
      result.set(line, res.tokens);
    }

    cache.version = document.version;
    return result;
  }

  dispose(): void {
    this.docCaches.clear();
    this.grammars.clear();
    this.registry?.dispose();
    this.registry = null;
  }
}
