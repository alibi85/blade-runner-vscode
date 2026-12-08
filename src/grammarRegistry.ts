import * as fs from 'node:fs';
import Module from 'node:module';
import * as path from 'node:path';
import * as vscode from 'vscode';
import * as vsctm from 'vscode-textmate';
import {
  createJavaScriptRegexEngine,
  defaultJavaScriptRegexConstructor,
} from '@shikijs/engine-javascript';
import {
  BRACKET_GLOW_INDEX,
  OPERATOR_BLUE_INDEX,
  isBlankRange,
  lookupGlowBucketIndex,
} from './palette.ts';
import type { ThemeDefinition } from './scopeMatcher.ts';

interface ContributedGrammar {
  language?: string;
  scopeName?: string;
  path?: string;
  injectTo?: string[];
}

interface ColorLut {
  normal: Int8Array;
  italic: Int8Array;
}

interface CompiledGrammar {
  grammar: vsctm.IGrammar;
  lut: ColorLut;
  isJsStrict: boolean;
}

interface DocumentLineCache {
  languageId: string;
  states: Array<vsctm.StateStack | undefined>;
  /**
   * Per-line packed glow triples `[start, end, bucketIndex, ...]`,
   * `null` when tokenized with zero glowing tokens, or `undefined` when dirty.
   */
  spans: Array<Int32Array | null | undefined>;
  dirtyFrom: number;
  dirtyThrough: number;
}

interface HostOnigurumaModule {
  loadWASM: (data: ArrayBuffer | Uint8Array) => Promise<void>;
  OnigScanner: new (patterns: string[]) => vsctm.OnigScanner;
  OnigString: new (s: string) => vsctm.OnigString;
}

export interface DocumentChangeLike {
  readonly range: {
    readonly start: { readonly line: number };
    readonly end: { readonly line: number };
  };
  readonly text: string;
}

const MAX_TOKENIZE_LINE_LENGTH = 4000;
const FG_COLOR_MASK = 0x1ff;
const FG_COLOR_SHIFT = 15;
const ITALIC_BIT = 1 << 11;

/**
 * Grammars known to rely on Oniguruma-specific regex features (such as
 * multi-codepoint `\x{A B C}` escapes, conditionals, or C++ lookbehinds) that
 * benefit from the host IDE's native Oniguruma WASM when available.
 */
const NATIVE_ONIG_SCOPES = new Set<string>([
  'source.yaml',
  'source.cpp',
  'source.cpp.embedded.macro',
]);

function countNewlines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      count++;
    }
  }
  return count;
}

function preprocessOnigPattern(pattern: string): string {
  // Expand Oniguruma multi-codepoint `\x{FEFF FFFE FFFF}` escapes so forgiving
  // JS fallback doesn't drop outer block rules (e.g. YAML).
  if (!pattern.includes('\\x{')) {
    return pattern;
  }
  return pattern.replace(/\\x\{([0-9a-fA-F]+(?:\s+[0-9a-fA-F]+)+)\}/g, (_, list: string) =>
    list
      .trim()
      .split(/\s+/)
      .map((hex) => `\\x{${hex}}`)
      .join(''),
  );
}

function toRawTheme(theme: ThemeDefinition & { name?: string; colors?: Record<string, string> }): vsctm.IRawTheme {
  const settings: vsctm.IRawTheme["settings"] = [];
  const fg = theme.colors?.['editor.foreground'];
  const bg = theme.colors?.['editor.background'];
  if (fg || bg) {
    settings.push({ settings: { foreground: fg, background: bg } });
  }
  for (const rule of theme.tokenColors ?? []) {
    settings.push({
      name: rule.name,
      scope: rule.scope as string | string[] | undefined,
      settings: {
        foreground: rule.settings.foreground,
        fontStyle: rule.settings.fontStyle,
      },
    });
  }
  return { name: theme.name ?? 'Blade Runner', settings };
}

function buildColorLut(registry: vsctm.Registry): ColorLut {
  const colorMap = registry.getColorMap();
  const normal = new Int8Array(colorMap.length);
  const italic = new Int8Array(colorMap.length);
  normal.fill(-1);
  italic.fill(-1);
  for (let i = 1; i < colorMap.length; i++) {
    const hex = colorMap[i];
    if (!hex) {
      continue;
    }
    normal[i] = lookupGlowBucketIndex(hex, false);
    italic[i] = lookupGlowBucketIndex(hex, true);
  }
  return { normal, italic };
}

function isBracketCharCode(c: number): boolean {
  return c === 40 || c === 41 || c === 91 || c === 93 || c === 123 || c === 125;
}

function packLineGlowSpans(text: string, tokens: Uint32Array, lut: ColorLut): Int32Array | null {
  const len = tokens.length;
  if (len === 0) {
    return null;
  }
  let buf: number[] | null = null;
  const textLen = text.length;
  const normal = lut.normal;
  const italic = lut.italic;

  for (let i = 0; i < len; i += 2) {
    const meta = tokens[i + 1];
    const fg = (meta >>> FG_COLOR_SHIFT) & FG_COLOR_MASK;
    const bucket = (meta & ITALIC_BIT) !== 0 ? italic[fg] : normal[fg];
    if (bucket < 0) {
      continue;
    }
    const start = tokens[i];
    const end = i + 2 < len ? tokens[i + 2] : textLen;
    if (end <= start || isBlankRange(text, start, end)) {
      continue;
    }
    if (bucket === OPERATOR_BLUE_INDEX) {
      // tokenizeLine2 merges adjacent same-color tokens (e.g. `():` or `(!`),
      // so partition #55A2FF runs into bracket vs operator sub-spans to preserve
      // currentColor rainbow bracket glow on every bracket character.
      let p = start;
      const clampedEnd = end < textLen ? end : textLen;
      while (p < clampedEnd) {
        const c = text.charCodeAt(p);
        if (c === 32 || c === 9) {
          p++;
          continue;
        }
        const isBracket = isBracketCharCode(c);
        const runStart = p;
        p++;
        while (p < clampedEnd) {
          const nc = text.charCodeAt(p);
          if (nc === 32 || nc === 9) {
            break;
          }
          if (isBracketCharCode(nc) !== isBracket) {
            break;
          }
          p++;
        }
        const runBucket = isBracket ? BRACKET_GLOW_INDEX : OPERATOR_BLUE_INDEX;
        if (buf === null) {
          buf = [runStart, p, runBucket];
        } else {
          buf.push(runStart, p, runBucket);
        }
      }
      continue;
    }
    if (buf === null) {
      buf = [start, end, bucket];
    } else {
      buf.push(start, end, bucket);
    }
  }
  return buf === null ? null : Int32Array.from(buf);
}

async function tryLoadHostOnigLib(): Promise<vsctm.IOnigLib | null> {
  const appRoot = (vscode as { env?: { appRoot?: string } }).env?.appRoot;
  if (!appRoot) {
    return null;
  }
  const candidates = [
    {
      mod: path.join(appRoot, 'node_modules.asar', 'vscode-oniguruma'),
      wasm: path.join(appRoot, 'node_modules.asar.unpacked', 'vscode-oniguruma', 'release', 'onig.wasm'),
    },
    {
      mod: path.join(appRoot, 'node_modules', 'vscode-oniguruma'),
      wasm: path.join(appRoot, 'node_modules', 'vscode-oniguruma', 'release', 'onig.wasm'),
    },
  ];
  const hostRequire = Module.createRequire(path.join(appRoot, 'package.json'));
  for (const cand of candidates) {
    try {
      const wasmBin = await fs.promises.readFile(cand.wasm);
      const onig = hostRequire(cand.mod) as HostOnigurumaModule;
      await onig.loadWASM(wasmBin.buffer.slice(wasmBin.byteOffset, wasmBin.byteOffset + wasmBin.byteLength));
      return {
        createOnigScanner: (patterns: string[]) => new onig.OnigScanner(patterns),
        createOnigString: (s: string) => new onig.OnigString(s),
      };
    } catch {
      // Try next candidate or fall back cleanly to JS engine
    }
  }
  return null;
}

export class GrammarRegistry {
  private readonly themeDef: ThemeDefinition & { name?: string; colors?: Record<string, string> };
  private rawTheme: vsctm.IRawTheme | null = null;
  private jsRegistry: vsctm.Registry | null = null;
  private jsLut: ColorLut | null = null;
  private fallbackRegistry: vsctm.Registry | null = null;
  private fallbackLut: ColorLut | null = null;
  private fallbackInitPromise: Promise<void> | null = null;
  private indexed = false;

  private readonly scopeToPath = new Map<string, string>();
  private readonly langToScope = new Map<string, string>();
  private readonly injections = new Map<string, string[]>();
  private readonly rawGrammarCache = new Map<string, vsctm.IRawGrammar | null>();
  private readonly grammars = new Map<string, CompiledGrammar | null>();
  private readonly nativeFallbackScopes = new Set<string>(NATIVE_ONIG_SCOPES);
  private readonly docCaches = new Map<string, DocumentLineCache>();

  constructor(theme: ThemeDefinition & { name?: string; colors?: Record<string, string> }) {
    this.themeDef = theme;
  }

  private ensureJsRegistry(): void {
    if (!this.indexed) {
      this.indexInstalledGrammars();
      this.indexed = true;
    }
    if (this.jsRegistry) {
      return;
    }
    const jsEngine = createJavaScriptRegexEngine({ forgiving: false });
    this.jsRegistry = this.createRegistry(
      Promise.resolve({
        createOnigScanner: (patterns: string[]) => jsEngine.createScanner(patterns) as unknown as vsctm.OnigScanner,
        createOnigString: (s: string) => jsEngine.createString(s) as unknown as vsctm.OnigString,
      }),
    );
    this.jsLut = buildColorLut(this.jsRegistry);
  }

  private async ensureFallbackRegistry(): Promise<void> {
    if (this.fallbackRegistry) {
      return;
    }
    if (!this.fallbackInitPromise) {
      this.fallbackInitPromise = (async () => {
        const hostOnig = await tryLoadHostOnigLib();
        const onigLib =
          hostOnig ??
          (() => {
            const forgivingEngine = createJavaScriptRegexEngine({
              forgiving: true,
              regexConstructor: (p) => defaultJavaScriptRegexConstructor(preprocessOnigPattern(p)),
            });
            return {
              createOnigScanner: (patterns: string[]) =>
                forgivingEngine.createScanner(patterns) as unknown as vsctm.OnigScanner,
              createOnigString: (s: string) => forgivingEngine.createString(s) as unknown as vsctm.OnigString,
            };
          })();
        this.fallbackRegistry = this.createRegistry(Promise.resolve(onigLib));
        this.fallbackLut = buildColorLut(this.fallbackRegistry);
      })();
    }
    return this.fallbackInitPromise;
  }

  private createRegistry(onigLib: Promise<vsctm.IOnigLib>): vsctm.Registry {
    return new vsctm.Registry({
      theme: (this.rawTheme ??= toRawTheme(this.themeDef)),
      onigLib,
      loadGrammar: async (scopeName: string) => this.loadRawGrammar(scopeName),
      getInjections: (scopeName: string) => this.injections.get(scopeName),
    });
  }

  private async loadRawGrammar(scopeName: string): Promise<vsctm.IRawGrammar | null> {
    if (this.rawGrammarCache.has(scopeName)) {
      return this.rawGrammarCache.get(scopeName) ?? null;
    }
    const grammarPath = this.scopeToPath.get(scopeName);
    if (!grammarPath) {
      this.rawGrammarCache.set(scopeName, null);
      return null;
    }
    try {
      const content = await fs.promises.readFile(grammarPath, 'utf8');
      const parsed = vsctm.parseRawGrammar(content, grammarPath);
      this.rawGrammarCache.set(scopeName, parsed);
      return parsed;
    } catch {
      this.rawGrammarCache.set(scopeName, null);
      return null;
    }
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
        if (!this.scopeToPath.has(g.scopeName)) {
          this.scopeToPath.set(g.scopeName, resolved);
        }
        if (g.language && !this.langToScope.has(g.language)) {
          this.langToScope.set(g.language, g.scopeName);
        }
        if (Array.isArray(g.injectTo)) {
          for (const target of g.injectTo) {
            const list = this.injections.get(target) ?? [];
            if (!list.includes(g.scopeName)) {
              list.push(g.scopeName);
              this.injections.set(target, list);
            }
          }
        }
      }
    }
  }

  private async getCompiledGrammar(languageId: string): Promise<CompiledGrammar | null> {
    this.ensureJsRegistry();
    const scopeName = this.langToScope.get(languageId);
    if (!scopeName) {
      return null;
    }
    if (this.grammars.has(scopeName)) {
      return this.grammars.get(scopeName) ?? null;
    }
    if (!this.nativeFallbackScopes.has(scopeName) && this.jsRegistry && this.jsLut) {
      try {
        const grammar = await this.jsRegistry.loadGrammar(scopeName);
        const compiled = grammar ? { grammar, lut: this.jsLut, isJsStrict: true } : null;
        this.grammars.set(scopeName, compiled);
        return compiled;
      } catch {
        this.nativeFallbackScopes.add(scopeName);
      }
    }
    return this.loadFallbackGrammar(scopeName);
  }

  private async loadFallbackGrammar(scopeName: string): Promise<CompiledGrammar | null> {
    await this.ensureFallbackRegistry();
    if (!this.fallbackRegistry || !this.fallbackLut) {
      this.grammars.set(scopeName, null);
      return null;
    }
    try {
      const grammar = await this.fallbackRegistry.loadGrammar(scopeName);
      const compiled = grammar ? { grammar, lut: this.fallbackLut, isJsStrict: false } : null;
      this.grammars.set(scopeName, compiled);
      return compiled;
    } catch {
      this.grammars.set(scopeName, null);
      return null;
    }
  }

  /**
   * Incrementally adjusts cached line states and spans for VS Code document
   * edits (preserving surrounding lines for instant `StateStack.equals`
   * convergence on edits, insertions, and deletions).
   */
  applyDocumentChanges(uri: string, changes: readonly DocumentChangeLike[]): void {
    const cache = this.docCaches.get(uri);
    if (!cache || changes.length === 0) {
      return;
    }
    for (let i = 0; i < changes.length; i++) {
      const change = changes[i];
      const startLine = Math.max(0, change.range.start.line);
      const endLine = Math.max(startLine, change.range.end.line);
      const oldSpan = endLine - startLine;
      const newSpan = countNewlines(change.text);
      const delta = newSpan - oldSpan;

      if (startLine < cache.states.length) {
        if (delta > 0) {
          const insertAt = Math.min(startLine + 1, cache.states.length);
          const statePads = new Array<vsctm.StateStack | undefined>(delta);
          const spanPads = new Array<Int32Array | null | undefined>(delta);
          cache.states.splice(insertAt, 0, ...statePads);
          cache.spans.splice(insertAt, 0, ...spanPads);
        } else if (delta < 0) {
          const removeAt = Math.min(startLine + 1, cache.states.length);
          cache.states.splice(removeAt, -delta);
          cache.spans.splice(removeAt, -delta);
        }
        const clearEnd = Math.min(startLine + newSpan, cache.spans.length - 1);
        for (let line = startLine; line <= clearEnd; line++) {
          cache.spans[line] = undefined;
        }
      }

      if (startLine < cache.dirtyFrom) {
        cache.dirtyFrom = startLine;
      }
      if (cache.dirtyThrough >= startLine) {
        cache.dirtyThrough = Math.max(startLine + newSpan, cache.dirtyThrough + delta);
      } else {
        cache.dirtyThrough = Math.max(cache.dirtyThrough, startLine + newSpan);
      }
    }
  }

  invalidateDocument(uri: string, fromLine = 0, toLine = fromLine): void {
    const cache = this.docCaches.get(uri);
    if (!cache) {
      return;
    }
    if (fromLine <= 0 && toLine <= 0) {
      this.docCaches.delete(uri);
      return;
    }
    const clampedFrom = Math.max(0, fromLine);
    const clampedTo = Math.max(clampedFrom, toLine);
    const clearEnd = Math.min(clampedTo, cache.spans.length - 1);
    for (let line = clampedFrom; line <= clearEnd; line++) {
      cache.spans[line] = undefined;
    }
    if (clampedFrom < cache.dirtyFrom) {
      cache.dirtyFrom = clampedFrom;
    }
    if (clampedTo > cache.dirtyThrough) {
      cache.dirtyThrough = clampedTo;
    }
  }

  deleteDocument(uri: string): void {
    this.docCaches.delete(uri);
  }

  /**
   * Tokenizes lines `[startLine..endLine]` (inclusive) into compact per-line
   * glow spans (`Int32Array` triples `[start, end, bucketIndex]` or `null`),
   * reusing cached line spans on scroll and stopping immediately upon
   * `StateStack.equals` convergence after edits.
   */
  async tokenizeGlowRange(
    document: vscode.TextDocument,
    startLine: number,
    endLine: number,
  ): Promise<ReadonlyArray<Int32Array | null | undefined> | null> {
    let compiled = await this.getCompiledGrammar(document.languageId);
    if (!compiled) {
      return null;
    }

    const uri = document.uri.toString();
    const lineCount = document.lineCount;
    if (lineCount <= 0) {
      return null;
    }

    let cache = this.docCaches.get(uri);
    if (!cache || cache.languageId !== document.languageId) {
      cache = {
        languageId: document.languageId,
        states: [],
        spans: [],
        dirtyFrom: Number.POSITIVE_INFINITY,
        dirtyThrough: -1,
      };
      this.docCaches.set(uri, cache);
    }

    if (cache.states.length > lineCount) {
      cache.states.length = lineCount;
      cache.spans.length = lineCount;
    }

    const clampedStart = Math.max(0, startLine);
    const clampedEnd = Math.min(lineCount - 1, endLine);

    try {
      this.ensureRangeTokenized(document, cache, compiled, clampedStart, clampedEnd);
      return cache.spans;
    } catch {
      // If a strict JS grammar encounters an unsupported Oniguruma regex lazily
      // during tokenization, transparently switch that scope to the fallback engine.
      if (!compiled.isJsStrict) {
        return null;
      }
      const scopeName = this.langToScope.get(document.languageId);
      if (!scopeName) {
        return null;
      }
      this.nativeFallbackScopes.add(scopeName);
      this.grammars.delete(scopeName);
      this.docCaches.delete(uri);
      compiled = await this.loadFallbackGrammar(scopeName);
      if (!compiled) {
        return null;
      }
      const freshCache: DocumentLineCache = {
        languageId: document.languageId,
        states: [],
        spans: [],
        dirtyFrom: Number.POSITIVE_INFINITY,
        dirtyThrough: -1,
      };
      this.docCaches.set(uri, freshCache);
      try {
        this.ensureRangeTokenized(document, freshCache, compiled, clampedStart, clampedEnd);
        return freshCache.spans;
      } catch {
        return null;
      }
    }
  }

  private ensureRangeTokenized(
    document: vscode.TextDocument,
    cache: DocumentLineCache,
    compiled: CompiledGrammar,
    clampedStart: number,
    clampedEnd: number,
  ): void {
    const { grammar, lut } = compiled;

    // 1. Propagate any pending dirty region up to clampedEnd, stopping early
    //    the instant ruleStack converges back to the previously cached state.
    if (cache.dirtyFrom <= clampedEnd) {
      const startFrom = Math.min(cache.dirtyFrom, cache.states.length);
      let ruleStack: vsctm.StateStack =
        startFrom > 0 ? (cache.states[startFrom - 1] ?? vsctm.INITIAL) : vsctm.INITIAL;

      let line = startFrom;
      let converged = false;
      for (; line <= clampedEnd; line++) {
        const text = document.lineAt(line).text;
        const prevState = cache.states[line];
        if (text.length > MAX_TOKENIZE_LINE_LENGTH) {
          cache.states[line] = ruleStack;
          cache.spans[line] = null;
        } else {
          const res = grammar.tokenizeLine2(text, ruleStack);
          ruleStack = res.ruleStack;
          cache.states[line] = ruleStack;
          cache.spans[line] = packLineGlowSpans(text, res.tokens, lut);
        }
        if (
          line >= cache.dirtyThrough &&
          prevState !== undefined &&
          ruleStack.equals(prevState)
        ) {
          converged = true;
          break;
        }
      }
      if (converged) {
        cache.dirtyFrom = Number.POSITIVE_INFINITY;
        cache.dirtyThrough = -1;
      } else {
        cache.dirtyFrom = line;
      }
    }

    // 2. Extend high-water mark if scrolling into lines never tokenized before.
    if (cache.states.length <= clampedEnd) {
      const startFrom = cache.states.length;
      let ruleStack: vsctm.StateStack =
        startFrom > 0 ? (cache.states[startFrom - 1] ?? vsctm.INITIAL) : vsctm.INITIAL;

      for (let line = startFrom; line <= clampedEnd; line++) {
        const text = document.lineAt(line).text;
        if (text.length > MAX_TOKENIZE_LINE_LENGTH) {
          cache.states[line] = ruleStack;
          cache.spans[line] = null;
        } else {
          const res = grammar.tokenizeLine2(text, ruleStack);
          ruleStack = res.ruleStack;
          cache.states[line] = ruleStack;
          cache.spans[line] = packLineGlowSpans(text, res.tokens, lut);
        }
      }
    }

    // 3. Fill any remaining uncached holes inside [clampedStart..clampedEnd]
    //    (e.g., lines invalidated before a previous scroll jump).
    for (let line = clampedStart; line <= clampedEnd; line++) {
      if (cache.spans[line] !== undefined) {
        continue;
      }
      const ruleStack = line > 0 ? (cache.states[line - 1] ?? vsctm.INITIAL) : vsctm.INITIAL;
      const text = document.lineAt(line).text;
      if (text.length > MAX_TOKENIZE_LINE_LENGTH) {
        cache.states[line] = ruleStack;
        cache.spans[line] = null;
      } else {
        const res = grammar.tokenizeLine2(text, ruleStack);
        cache.states[line] = res.ruleStack;
        cache.spans[line] = packLineGlowSpans(text, res.tokens, lut);
      }
    }
  }

  dispose(): void {
    this.docCaches.clear();
    this.grammars.clear();
    this.rawGrammarCache.clear();
    this.jsRegistry?.dispose();
    this.jsRegistry = null;
    this.jsLut = null;
    this.fallbackRegistry?.dispose();
    this.fallbackRegistry = null;
    this.fallbackLut = null;
    this.fallbackInitPromise = null;
  }
}
