import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { GrammarRegistry } from './grammarRegistry.ts';
import {
  BRACKET_GLOW_KEY,
  YELLOW_SUBTLE_KEY,
  buildBracketGlowDecorationCss,
  buildGlowDecorationCss,
  getAllGlowingColors,
  isBracketText,
  lookupGlowTier,
} from './palette.ts';
import { BladeRunnerScopeMatcher, ThemeDefinition } from './scopeMatcher.ts';

const GLOW_INTENSITY = 1.0;
const GLOW_SPREAD = 1.0;
const THEME_SETTINGS_ID = 'alibi85.blade-runner';

interface SemanticSpan {
  line: number;
  startChar: number;
  endChar: number;
  color: string;
  italic: boolean;
}

interface SemanticCacheEntry {
  version: number;
  spansByLine: Map<number, SemanticSpan[]>;
}

const VIEWPORT_BUFFER_LINES = 25;
const DEBOUNCE_MS = 40;

export class BladeRunnerGlowController implements vscode.Disposable {
  private readonly matcher: BladeRunnerScopeMatcher;
  private readonly grammars: GrammarRegistry;
  private readonly decorations = new Map<string, vscode.TextEditorDecorationType>();
  private readonly semanticCache = new Map<string, SemanticCacheEntry>();
  private readonly pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [];
  private glowEnabled: boolean;
  private generation = 0;
  private disposed = false;

  constructor(extensionPath: string, initialGlowEnabled = true) {
    this.glowEnabled = initialGlowEnabled;
    const themePath = path.join(extensionPath, 'themes', 'blade-runner-color-theme.json');
    const themeDef = JSON.parse(fs.readFileSync(themePath, 'utf8')) as ThemeDefinition;
    this.matcher = new BladeRunnerScopeMatcher(themeDef);
    this.grammars = new GrammarRegistry(extensionPath);

    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (editor) {
          this.scheduleUpdate(editor, 0);
        }
      }),
      vscode.window.onDidChangeVisibleTextEditors((editors) => {
        for (const editor of editors) {
          this.scheduleUpdate(editor, 0);
        }
      }),
      vscode.window.onDidChangeTextEditorVisibleRanges((event) => {
        this.scheduleUpdate(event.textEditor, 15);
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        const uri = event.document.uri.toString();
        let minLine = Number.MAX_SAFE_INTEGER;
        for (const change of event.contentChanges) {
          if (change.range.start.line < minLine) {
            minLine = change.range.start.line;
          }
        }
        this.grammars.invalidateDocument(uri, minLine === Number.MAX_SAFE_INTEGER ? 0 : minLine);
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
        const timer = this.pendingTimers.get(uri);
        if (timer) {
          clearTimeout(timer);
          this.pendingTimers.delete(uri);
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

  private isBladeRunnerThemeActive(): boolean {
    if (!this.glowEnabled || vscode.window.activeColorTheme.kind !== vscode.ColorThemeKind.Dark) {
      return false;
    }
    return this.getConfiguredThemeName().trim().toLowerCase() === THEME_SETTINGS_ID;
  }

  private disposeDecorations(): void {
    for (const dec of this.decorations.values()) {
      dec.dispose();
    }
    this.decorations.clear();
  }

  private rebuildDecorations(): void {
    this.disposeDecorations();
    if (!this.isBladeRunnerThemeActive()) {
      return;
    }
    for (const hex of getAllGlowingColors()) {
      const css = buildGlowDecorationCss(hex, GLOW_INTENSITY, GLOW_SPREAD);
      if (!css) {
        continue;
      }
      // Deliberately set ONLY textDecoration (no fontWeight / fontStyle) to avoid
      // VS Code inline-decoration rendering bugs while keeping zero layout shift.
      const dec = vscode.window.createTextEditorDecorationType({
        textDecoration: css,
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      });
      this.decorations.set(hex, dec);
    }
    const yellowSubtleCss = buildGlowDecorationCss('#FEF998', GLOW_INTENSITY, GLOW_SPREAD, true);
    if (yellowSubtleCss) {
      const yellowSubtleDec = vscode.window.createTextEditorDecorationType({
        textDecoration: yellowSubtleCss,
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      });
      this.decorations.set(YELLOW_SUBTLE_KEY, yellowSubtleDec);
    }
    const bracketCss = buildBracketGlowDecorationCss(GLOW_INTENSITY, GLOW_SPREAD);
    if (bracketCss) {
      const bracketDec = vscode.window.createTextEditorDecorationType({
        textDecoration: bracketCss,
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      });
      this.decorations.set(BRACKET_GLOW_KEY, bracketDec);
    }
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

    if (!this.isBladeRunnerThemeActive()) {
      for (const editor of vscode.window.visibleTextEditors) {
        this.clearEditor(editor);
      }
      this.disposeDecorations();
      return;
    }

    if (this.decorations.size === 0) {
      this.rebuildDecorations();
    }
    for (const editor of vscode.window.visibleTextEditors) {
      this.scheduleUpdate(editor, 0);
    }
  }

  private clearEditor(editor: vscode.TextEditor): void {
    for (const dec of this.decorations.values()) {
      editor.setDecorations(dec, []);
    }
  }

  private scheduleUpdate(editor: vscode.TextEditor, delayMs: number): void {
    if (this.disposed || !this.isBladeRunnerThemeActive()) {
      return;
    }
    const key = editor.document.uri.toString();
    const existing = this.pendingTimers.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    const run = () => {
      this.pendingTimers.delete(key);
      void this.updateEditor(editor);
    };
    if (delayMs <= 0) {
      run();
    } else {
      this.pendingTimers.set(key, setTimeout(run, delayMs));
    }
  }

  private async getSemanticSpans(document: vscode.TextDocument): Promise<Map<number, SemanticSpan[]> | null> {
    const uri = document.uri.toString();
    const cached = this.semanticCache.get(uri);
    if (cached && cached.version === document.version) {
      return cached.spansByLine;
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

      const spansByLine = new Map<number, SemanticSpan[]>();
      const data = tokens.data;
      let line = 0;
      let startChar = 0;

      for (let i = 0; i + 4 < data.length; i += 5) {
        const deltaLine = data[i];
        const deltaStart = data[i + 1];
        const length = data[i + 2];
        const tokenTypeIdx = data[i + 3];
        const modifierBits = data[i + 4];

        line += deltaLine;
        startChar = deltaLine === 0 ? startChar + deltaStart : deltaStart;

        const tokenType = legend.tokenTypes[tokenTypeIdx];
        if (!tokenType || length <= 0) {
          continue;
        }
        const modifiers: string[] = [];
        if (modifierBits !== 0) {
          for (let bit = 0; bit < legend.tokenModifiers.length; bit++) {
            if ((modifierBits & (1 << bit)) !== 0) {
              modifiers.push(legend.tokenModifiers[bit]);
            }
          }
        }

        const resolved = this.matcher.resolveSemanticToken(tokenType, modifiers, document.languageId);
        if (!resolved) {
          continue;
        }
        let list = spansByLine.get(line);
        if (!list) {
          list = [];
          spansByLine.set(line, list);
        }
        list.push({
          line,
          startChar,
          endChar: startChar + length,
          color: resolved.color,
          italic: resolved.italic,
        });
      }

      this.semanticCache.set(uri, { version: document.version, spansByLine });
      return spansByLine;
    } catch {
      return null;
    }
  }

  private async updateEditor(editor: vscode.TextEditor): Promise<void> {
    if (this.disposed || !this.isBladeRunnerThemeActive()) {
      return;
    }
    const document = editor.document;
    if (editor.visibleRanges.length === 0) {
      return;
    }

    const generationAtStart = this.generation;
    const versionAtStart = document.version;
    const buckets = new Map<string, vscode.Range[]>();
    for (const hex of this.decorations.keys()) {
      buckets.set(hex, []);
    }

    // Merge visible ranges with scroll buffer
    let minLine = document.lineCount - 1;
    let maxLine = 0;
    for (const vr of editor.visibleRanges) {
      minLine = Math.min(minLine, Math.max(0, vr.start.line - VIEWPORT_BUFFER_LINES));
      maxLine = Math.max(maxLine, Math.min(document.lineCount - 1, vr.end.line + VIEWPORT_BUFFER_LINES));
    }

    const [tmTokensByLine, semanticByLine] = await Promise.all([
      this.grammars.tokenizeRange(document, minLine, maxLine),
      this.getSemanticSpans(document),
    ]);

    if (this.disposed || generationAtStart !== this.generation || document.version !== versionAtStart || !this.isBladeRunnerThemeActive()) {
      return;
    }

    for (let line = minLine; line <= maxLine; line++) {
      const semanticSpans = semanticByLine?.get(line) ?? [];
      const tmTokens = tmTokensByLine.get(line);

      const lineText = document.lineAt(line).text;

      // Emit glowing semantic tokens first (compiler-accurate)
      for (const span of semanticSpans) {
        if (lookupGlowTier(span.color, span.italic)) {
          const targetKey =
            span.color === '#55A2FF' && isBracketText(lineText.slice(span.startChar, span.endChar))
              ? BRACKET_GLOW_KEY
              : span.color === '#FEF998' && span.italic
                ? YELLOW_SUBTLE_KEY
                : span.color;
          buckets.get(targetKey)?.push(new vscode.Range(line, span.startChar, line, span.endChar));
        }
      }

      if (!tmTokens) {
        continue;
      }

      for (const tok of tmTokens) {
        const start = tok.startIndex;
        const end = tok.endIndex;
        if (end <= start) {
          continue;
        }
        // Skip pure whitespace tokens
        if (!/\S/.test(lineText.slice(start, end))) {
          continue;
        }
        const glowTok = this.matcher.resolveTextMateGlowToken(tok.scopes);
        if (!glowTok) {
          continue;
        }
        // Subtract any LSP semantic token spans so compiler-accurate semantic tokens own
        // crispness/glow without dropping adjacent punctuation or operators.
        let segments: Array<[number, number]> = [[start, end]];
        for (const span of semanticSpans) {
          if (span.endChar <= start || span.startChar >= end) {
            continue;
          }
          const next: Array<[number, number]> = [];
          for (const [segStart, segEnd] of segments) {
            if (span.endChar <= segStart || span.startChar >= segEnd) {
              next.push([segStart, segEnd]);
            } else {
              if (segStart < span.startChar) {
                next.push([segStart, span.startChar]);
              }
              if (span.endChar < segEnd) {
                next.push([span.endChar, segEnd]);
              }
            }
          }
          segments = next;
          if (segments.length === 0) {
            break;
          }
        }
        for (const [segStart, segEnd] of segments) {
          const segText = lineText.slice(segStart, segEnd);
          if (!/\S/.test(segText)) {
            continue;
          }
          const targetKey =
            glowTok.color === '#55A2FF' && isBracketText(segText)
              ? BRACKET_GLOW_KEY
              : glowTok.color === '#FEF998' && glowTok.italic
                ? YELLOW_SUBTLE_KEY
                : glowTok.color;
          buckets.get(targetKey)?.push(new vscode.Range(line, segStart, line, segEnd));
        }
      }
    }

    for (const [hex, dec] of this.decorations.entries()) {
      editor.setDecorations(dec, buckets.get(hex) ?? []);
    }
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
