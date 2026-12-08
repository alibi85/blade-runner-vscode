import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  BRACKET_GLOW_INDEX,
  GLOW_BUCKET_COUNT,
  GLOW_COLOR_ENTRIES,
  OPERATOR_BLUE_INDEX,
  buildBracketGlowDecorationCss,
  buildGlowDecorationCss,
  isBlankRange,
  isBracketRange,
} from './palette.ts';
import {
  BladeRunnerScopeMatcher,
  SEMANTIC_NO_MATCH,
  type CompiledSemanticLookup,
  type ThemeDefinition,
} from './scopeMatcher.ts';
import { GrammarRegistry } from './grammarRegistry.ts';

interface CachedSemanticDoc {
  readonly version: number;
  readonly languageId: string;
  readonly data: Uint32Array;
  readonly lookup: CompiledSemanticLookup;
  /** Packed checkpoints `[dataIndex, line, startChar, ...]` every CHECKPOINT_TOKEN_STRIDE tokens. */
  readonly checkpoints: Int32Array | null;
}

const VIEWPORT_BUFFER_LINES = 25;
const DEBOUNCE_MS = 25;
const THEME_SETTINGS_ID = 'blade runner';
const GLOW_INTENSITY = 1.0;
const GLOW_SPREAD = 1.0;
const CHECKPOINT_TOKEN_STRIDE = 64;
const CHECKPOINT_DATA_STRIDE = CHECKPOINT_TOKEN_STRIDE * 5;
const EMPTY_RANGES: readonly vscode.Range[] = [];

function buildSemanticCheckpoints(data: Uint32Array): Int32Array | null {
  if (data.length < CHECKPOINT_DATA_STRIDE) {
    return null;
  }
  const count = Math.floor(data.length / CHECKPOINT_DATA_STRIDE);
  const checkpoints = new Int32Array(count * 3);
  let line = 0;
  let startChar = 0;
  let cpIdx = 0;
  let nextCheckpoint = CHECKPOINT_DATA_STRIDE;

  for (let i = 0; i + 4 < data.length; i += 5) {
    const dLine = data[i];
    const dStart = data[i + 1];
    line += dLine;
    startChar = dLine === 0 ? startChar + dStart : dStart;
    if (i + 5 === nextCheckpoint) {
      checkpoints[cpIdx] = i + 5;
      checkpoints[cpIdx + 1] = line;
      checkpoints[cpIdx + 2] = startChar;
      cpIdx += 3;
      nextCheckpoint += CHECKPOINT_DATA_STRIDE;
    }
  }
  return checkpoints;
}

function extractSemanticViewportSpans(
  semDoc: CachedSemanticDoc,
  minLine: number,
  maxLine: number,
): Array<number[] | undefined> {
  const spanCount = maxLine - minLine + 1;
  const byLine = new Array<number[] | undefined>(spanCount);
  const data = semDoc.data;
  const lookup = semDoc.lookup;

  let i = 0;
  let line = 0;
  let startChar = 0;

  const cps = semDoc.checkpoints;
  if (cps !== null && minLine > 0) {
    let lo = 0;
    let hi = cps.length / 3 - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const cpLine = cps[mid * 3 + 1];
      if (cpLine < minLine) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (best >= 0) {
      i = cps[best * 3];
      line = cps[best * 3 + 1];
      startChar = cps[best * 3 + 2];
    }
  }

  for (; i + 4 < data.length; i += 5) {
    const dLine = data[i];
    const dStart = data[i + 1];
    line += dLine;
    if (line > maxLine) {
      break;
    }
    startChar = dLine === 0 ? startChar + dStart : dStart;
    if (line < minLine) {
      continue;
    }
    const length = data[i + 2];
    if (length <= 0) {
      continue;
    }
    const bucket = lookup(data[i + 3], data[i + 4]);
    if (bucket === SEMANTIC_NO_MATCH) {
      continue;
    }
    const rel = line - minLine;
    let list = byLine[rel];
    if (!list) {
      list = [startChar, startChar + length, bucket];
      byLine[rel] = list;
    } else {
      list.push(startChar, startChar + length, bucket);
    }
  }

  return byLine;
}

export class BladeRunnerGlowController implements vscode.Disposable {
  private readonly matcher: BladeRunnerScopeMatcher;
  private readonly grammars: GrammarRegistry;
  private readonly decorationList: Array<vscode.TextEditorDecorationType | null> = new Array(
    GLOW_BUCKET_COUNT,
  ).fill(null);
  private hasDecorations = false;
  private readonly pendingTimers = new Map<vscode.TextEditor, ReturnType<typeof setTimeout>>();
  private readonly semanticCache = new Map<string, CachedSemanticDoc>();
  private readonly compiledLookups = new WeakMap<
    vscode.SemanticTokensLegend,
    Map<string, CompiledSemanticLookup>
  >();
  private editorActiveMask = new WeakMap<vscode.TextEditor, number>();
  private readonly disposables: vscode.Disposable[] = [];
  private glowEnabled: boolean;
  private themeActive = false;
  private generation = 0;
  private disposed = false;

  constructor(extensionPath: string, initialGlowEnabled = true) {
    this.glowEnabled = initialGlowEnabled;
    const themePath = path.join(extensionPath, 'themes', 'blade-runner-color-theme.json');
    const themeDef = JSON.parse(fs.readFileSync(themePath, 'utf8')) as ThemeDefinition & {
      name?: string;
      colors?: Record<string, string>;
    };
    this.matcher = new BladeRunnerScopeMatcher(themeDef);
    this.grammars = new GrammarRegistry(themeDef);

    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (editor) {
          this.scheduleUpdate(editor, 0);
        }
      }),
      vscode.window.onDidChangeVisibleTextEditors((editors) => {
        const visibleSet = new Set(editors);
        for (const [ed, timer] of this.pendingTimers.entries()) {
          if (!visibleSet.has(ed)) {
            clearTimeout(timer);
            this.pendingTimers.delete(ed);
          }
        }
        for (const editor of editors) {
          this.scheduleUpdate(editor, 0);
        }
      }),
      vscode.window.onDidChangeTextEditorVisibleRanges((event) => {
        this.scheduleUpdate(event.textEditor, 15);
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        const uri = event.document.uri.toString();
        if (event.contentChanges.length > 0) {
          this.grammars.applyDocumentChanges(uri, event.contentChanges);
        } else {
          this.grammars.invalidateDocument(uri, 0);
        }
        this.semanticCache.delete(uri);
        for (const editor of vscode.window.visibleTextEditors) {
          if (editor.document === event.document) {
            this.scheduleUpdate(editor, DEBOUNCE_MS);
          }
        }
      }),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        const uri = doc.uri.toString();
        this.grammars.deleteDocument(uri);
        this.semanticCache.delete(uri);
        for (const [ed, timer] of this.pendingTimers.entries()) {
          if (ed.document === doc) {
            clearTimeout(timer);
            this.pendingTimers.delete(ed);
          }
        }
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration('workbench.colorTheme') ||
          event.affectsConfiguration('window.autoDetectColorScheme') ||
          event.affectsConfiguration('window.autoDetectHighContrast') ||
          event.affectsConfiguration('workbench.preferredDarkColorTheme') ||
          event.affectsConfiguration('workbench.preferredLightColorTheme') ||
          event.affectsConfiguration('workbench.preferredHighContrastColorTheme') ||
          event.affectsConfiguration('workbench.preferredHighContrastLightColorTheme')
        ) {
          this.refreshAll();
        }
      }),
      vscode.window.onDidChangeActiveColorTheme(() => {
        this.refreshAll();
      }),
    );

    this.refreshAll();
  }

  private getConfiguredThemeName(): string {
    const wb = vscode.workspace.getConfiguration('workbench');
    const win = vscode.workspace.getConfiguration('window');
    const kind = vscode.window.activeColorTheme.kind;
    if (
      win.get<boolean>('autoDetectHighContrast', true) &&
      (kind === vscode.ColorThemeKind.HighContrast || kind === vscode.ColorThemeKind.HighContrastLight)
    ) {
      return kind === vscode.ColorThemeKind.HighContrastLight
        ? wb.get<string>('preferredHighContrastLightColorTheme', '')
        : wb.get<string>('preferredHighContrastColorTheme', '');
    }
    if (win.get<boolean>('autoDetectColorScheme', false)) {
      return kind === vscode.ColorThemeKind.Light
        ? wb.get<string>('preferredLightColorTheme', '')
        : wb.get<string>('preferredDarkColorTheme', '');
    }
    return wb.get<string>('colorTheme', '');
  }

  private computeThemeActive(): boolean {
    if (!this.glowEnabled || vscode.window.activeColorTheme.kind !== vscode.ColorThemeKind.Dark) {
      return false;
    }
    return this.getConfiguredThemeName().trim().toLowerCase() === THEME_SETTINGS_ID;
  }

  isGlowEnabled(): boolean {
    return this.glowEnabled;
  }

  setGlowEnabled(enabled: boolean): void {
    if (this.glowEnabled === enabled) {
      return;
    }
    this.glowEnabled = enabled;
    this.refreshAll();
  }

  private disposeDecorations(): void {
    for (let i = 0; i < GLOW_BUCKET_COUNT; i++) {
      const dec = this.decorationList[i];
      if (dec) {
        dec.dispose();
        this.decorationList[i] = null;
      }
    }
    this.hasDecorations = false;
    this.editorActiveMask = new WeakMap<vscode.TextEditor, number>();
  }

  private rebuildDecorations(): void {
    this.disposeDecorations();
    if (!this.themeActive) {
      return;
    }
    for (let i = 0; i < GLOW_COLOR_ENTRIES.length; i++) {
      const css = buildGlowDecorationCss(GLOW_COLOR_ENTRIES[i].hex, GLOW_INTENSITY, GLOW_SPREAD);
      if (!css) {
        continue;
      }
      // Deliberately set ONLY textDecoration (no fontWeight / fontStyle) to avoid
      // VS Code inline-decoration rendering bugs while keeping zero layout shift.
      this.decorationList[i] = vscode.window.createTextEditorDecorationType({
        textDecoration: css,
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      });
    }
    const yellowSubtleCss = buildGlowDecorationCss('#FEF998', GLOW_INTENSITY, GLOW_SPREAD, true);
    if (yellowSubtleCss) {
      this.decorationList[GLOW_COLOR_ENTRIES.length] = vscode.window.createTextEditorDecorationType({
        textDecoration: yellowSubtleCss,
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      });
    }
    const bracketCss = buildBracketGlowDecorationCss(GLOW_INTENSITY, GLOW_SPREAD);
    if (bracketCss) {
      this.decorationList[BRACKET_GLOW_INDEX] = vscode.window.createTextEditorDecorationType({
        textDecoration: bracketCss,
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      });
    }
    this.hasDecorations = true;
  }

  private cancelPendingTimers(): void {
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
  }

  refreshAll(): void {
    if (this.disposed) {
      return;
    }
    this.generation++;
    this.cancelPendingTimers();
    this.themeActive = this.computeThemeActive();

    if (!this.themeActive) {
      for (const editor of vscode.window.visibleTextEditors) {
        this.clearEditor(editor);
      }
      this.disposeDecorations();
      return;
    }

    if (!this.hasDecorations) {
      this.rebuildDecorations();
    }
    for (const editor of vscode.window.visibleTextEditors) {
      this.scheduleUpdate(editor, 0);
    }
  }

  private clearEditor(editor: vscode.TextEditor): void {
    for (let i = 0; i < GLOW_BUCKET_COUNT; i++) {
      const dec = this.decorationList[i];
      if (dec) {
        editor.setDecorations(dec, EMPTY_RANGES);
      }
    }
    this.editorActiveMask.delete(editor);
  }

  private scheduleUpdate(editor: vscode.TextEditor, delayMs: number): void {
    if (this.disposed || !this.themeActive) {
      return;
    }
    const existing = this.pendingTimers.get(editor);
    if (existing) {
      clearTimeout(existing);
    }
    const run = () => {
      this.pendingTimers.delete(editor);
      void this.updateEditor(editor);
    };
    if (delayMs <= 0) {
      run();
    } else {
      this.pendingTimers.set(editor, setTimeout(run, delayMs));
    }
  }

  private getCompiledLookup(
    legend: vscode.SemanticTokensLegend,
    languageId: string,
  ): CompiledSemanticLookup {
    let byLang = this.compiledLookups.get(legend);
    if (!byLang) {
      byLang = new Map<string, CompiledSemanticLookup>();
      this.compiledLookups.set(legend, byLang);
    }
    let fn = byLang.get(languageId);
    if (!fn) {
      fn = this.matcher.compileSemanticLookup(legend, languageId);
      byLang.set(languageId, fn);
    }
    return fn;
  }

  private async getSemanticDoc(document: vscode.TextDocument): Promise<CachedSemanticDoc | null> {
    const uri = document.uri.toString();
    const cached = this.semanticCache.get(uri);
    if (cached && cached.version === document.version && cached.languageId === document.languageId) {
      return cached;
    }

    try {
      const legend = await vscode.commands.executeCommand<vscode.SemanticTokensLegend | undefined>(
        'vscode.provideDocumentSemanticTokensLegend',
        document.uri,
      );
      if (!legend || legend.tokenTypes.length === 0) {
        return null;
      }
      const tokens = await vscode.commands.executeCommand<vscode.SemanticTokens | undefined>(
        'vscode.provideDocumentSemanticTokens',
        document.uri,
      );
      if (!tokens || !tokens.data || tokens.data.length === 0) {
        return null;
      }
      const lookup = this.getCompiledLookup(legend, document.languageId);
      const doc: CachedSemanticDoc = {
        version: document.version,
        languageId: document.languageId,
        data: tokens.data,
        lookup,
        checkpoints: buildSemanticCheckpoints(tokens.data),
      };
      this.semanticCache.set(uri, doc);
      return doc;
    } catch {
      return null;
    }
  }

  private async updateEditor(editor: vscode.TextEditor): Promise<void> {
    if (this.disposed || !this.themeActive) {
      return;
    }
    const document = editor.document;
    if (editor.visibleRanges.length === 0 || document.lineCount === 0) {
      return;
    }

    const generationAtStart = this.generation;
    const versionAtStart = document.version;

    // Merge visible ranges with scroll buffer
    let minLine = document.lineCount - 1;
    let maxLine = 0;
    for (const vr of editor.visibleRanges) {
      minLine = Math.min(minLine, Math.max(0, vr.start.line - VIEWPORT_BUFFER_LINES));
      maxLine = Math.max(maxLine, Math.min(document.lineCount - 1, vr.end.line + VIEWPORT_BUFFER_LINES));
    }

    const [tmSpansByLine, semDoc] = await Promise.all([
      this.grammars.tokenizeGlowRange(document, minLine, maxLine),
      this.getSemanticDoc(document),
    ]);

    if (
      this.disposed ||
      generationAtStart !== this.generation ||
      document.version !== versionAtStart ||
      !this.themeActive
    ) {
      return;
    }

    const buckets: vscode.Range[][] = new Array(GLOW_BUCKET_COUNT);
    for (let i = 0; i < GLOW_BUCKET_COUNT; i++) {
      buckets[i] = [];
    }

    const semByLine = semDoc ? extractSemanticViewportSpans(semDoc, minLine, maxLine) : null;

    for (let line = minLine; line <= maxLine; line++) {
      const semSpans = semByLine ? semByLine[line - minLine] : undefined;
      const tmSpans = tmSpansByLine ? tmSpansByLine[line] : null;

      if (!semSpans) {
        if (!tmSpans) {
          continue;
        }
        for (let t = 0; t < tmSpans.length; t += 3) {
          buckets[tmSpans[t + 2]].push(new vscode.Range(line, tmSpans[t], line, tmSpans[t + 1]));
        }
        continue;
      }

      const lineText = document.lineAt(line).text;
      const semLen = semSpans.length;

      // Emit glowing semantic tokens first (compiler-accurate)
      for (let s = 0; s < semLen; s += 3) {
        let bucket = semSpans[s + 2];
        if (bucket >= 0) {
          const start = semSpans[s];
          const end = semSpans[s + 1];
          if (bucket === OPERATOR_BLUE_INDEX && isBracketRange(lineText, start, end)) {
            bucket = BRACKET_GLOW_INDEX;
          }
          buckets[bucket].push(new vscode.Range(line, start, line, end));
        }
      }

      if (!tmSpans) {
        continue;
      }

      // Two-pointer O(T + S) subtraction of semantic spans from TextMate glow spans
      let si = 0;
      for (let t = 0; t < tmSpans.length; t += 3) {
        const start = tmSpans[t];
        const end = tmSpans[t + 1];
        const bucket = tmSpans[t + 2];

        while (si < semLen && semSpans[si + 1] <= start) {
          si += 3;
        }
        if (si >= semLen || semSpans[si] >= end) {
          buckets[bucket].push(new vscode.Range(line, start, line, end));
          continue;
        }

        const isOpOrBracket = bucket === OPERATOR_BLUE_INDEX || bucket === BRACKET_GLOW_INDEX;
        let cur = start;
        for (let j = si; j < semLen && semSpans[j] < end; j += 3) {
          const ss = semSpans[j];
          const se = semSpans[j + 1];
          if (ss > cur && !isBlankRange(lineText, cur, ss)) {
            const targetBucket = isOpOrBracket
              ? isBracketRange(lineText, cur, ss)
                ? BRACKET_GLOW_INDEX
                : OPERATOR_BLUE_INDEX
              : bucket;
            buckets[targetBucket].push(new vscode.Range(line, cur, line, ss));
          }
          if (se > cur) {
            cur = se;
            if (cur >= end) {
              break;
            }
          }
        }
        if (cur < end && !isBlankRange(lineText, cur, end)) {
          const targetBucket = isOpOrBracket
            ? isBracketRange(lineText, cur, end)
              ? BRACKET_GLOW_INDEX
              : OPERATOR_BLUE_INDEX
            : bucket;
          buckets[targetBucket].push(new vscode.Range(line, cur, line, end));
        }
      }
    }

    const prevMask = this.editorActiveMask.get(editor) ?? 0;
    let nextMask = 0;
    for (let i = 0; i < GLOW_BUCKET_COUNT; i++) {
      const dec = this.decorationList[i];
      if (!dec) {
        continue;
      }
      const ranges = buckets[i];
      const bit = 1 << i;
      if (ranges.length > 0) {
        nextMask |= bit;
        editor.setDecorations(dec, ranges);
      } else if ((prevMask & bit) !== 0) {
        editor.setDecorations(dec, EMPTY_RANGES);
      }
    }
    this.editorActiveMask.set(editor, nextMask);
  }

  dispose(): void {
    this.disposed = true;
    this.generation++;
    this.cancelPendingTimers();
    for (const editor of vscode.window.visibleTextEditors) {
      this.clearEditor(editor);
    }
    this.disposeDecorations();
    this.grammars.dispose();
    this.semanticCache.clear();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
