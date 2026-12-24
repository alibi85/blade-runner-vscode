import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'node:module';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('bundled dist/extension.js activates only on Blade Runner, clears before disposing on theme switch, and disposes cleanly', () => {
  const events: string[] = [];
  const createdDecorations: Array<Record<string, unknown>> = [];
  const disposedDecorations: Array<Record<string, unknown>> = [];
  const registeredCommands = new Map<string, () => Promise<void> | void>();
  const globalStateStore = new Map<string, unknown>();
  let activeColorThemeListener: (() => void) | undefined;
  let configListener: ((e: { affectsConfiguration: (k: string) => boolean }) => void) | undefined;
  let currentTheme = 'Blade Runner';
  const activeColorTheme = { kind: 2 };

  const mockEditor = {
    document: { uri: { toString: () => 'file:///mock.ts' }, version: 1, lineCount: 0 },
    visibleRanges: [],
    setDecorations: (_dec: unknown, ranges: unknown[]) => {
      if (ranges.length === 0) {
        events.push('clear');
      }
    },
  };

  const modAny = Module as unknown as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = modAny._load;

  modAny._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === 'vscode') {
      return {
        ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
        DecorationRangeBehavior: { ClosedClosed: 1 },
        DiagnosticTag: { Unnecessary: 1, Deprecated: 2 },
        languages: {
          getDiagnostics: () => [],
          onDidChangeDiagnostics: () => ({ dispose() {} }),
        },
        Range: class Range {
          startLine: number;
          startChar: number;
          endLine: number;
          endChar: number;
          constructor(startLine: number, startChar: number, endLine: number, endChar: number) {
            this.startLine = startLine;
            this.startChar = startChar;
            this.endLine = endLine;
            this.endChar = endChar;
          }
        },
        extensions: { all: [] },
        window: {
          activeColorTheme,
          visibleTextEditors: [mockEditor],
          onDidChangeActiveTextEditor: () => ({ dispose() {} }),
          onDidChangeVisibleTextEditors: () => ({ dispose() {} }),
          onDidChangeTextEditorVisibleRanges: () => ({ dispose() {} }),
          onDidChangeActiveColorTheme: (cb: () => void) => {
            activeColorThemeListener = cb;
            return { dispose() {} };
          },
          createTextEditorDecorationType: (opts: Record<string, unknown>) => {
            createdDecorations.push(opts);
            return {
              dispose() {
                events.push('dispose');
                disposedDecorations.push(opts);
              },
            };
          },
          setStatusBarMessage: () => ({ dispose() {} }),
        },
        workspace: {
          onDidChangeTextDocument: () => ({ dispose() {} }),
          onDidCloseTextDocument: () => ({ dispose() {} }),
          onDidChangeConfiguration: (cb: (e: { affectsConfiguration: (k: string) => boolean }) => void) => {
            configListener = cb;
            return { dispose() {} };
          },
          getConfiguration: (section: string) => ({
            get: (key: string, def: unknown) => {
              if (section === 'workbench' && key === 'colorTheme') {
                return currentTheme;
              }
              return def;
            },
            update: async () => {},
          }),
        },
        commands: {
          registerCommand: (id: string, cb: () => Promise<void> | void) => {
            registeredCommands.set(id, cb);
            return { dispose() {} };
          },
          executeCommand: async () => undefined,
        },
        ConfigurationTarget: { Global: 1 },
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    const req = Module.createRequire(import.meta.url);
    const bundlePath = path.join(rootDir, 'dist', 'extension.js');
    delete req.cache[bundlePath];
    const ext = req(bundlePath) as {
      activate: (ctx: {
        extensionPath: string;
        subscriptions: unknown[];
        globalState: {
          get: <T>(key: string, def: T) => T;
          update: (key: string, val: unknown) => Promise<void>;
        };
      }) => void;
      deactivate: () => void;
    };

    ext.activate({
      extensionPath: rootDir,
      subscriptions: [],
      globalState: {
        get: <T>(key: string, def: T) => (globalStateStore.has(key) ? (globalStateStore.get(key) as T) : def),
        update: async (key: string, val: unknown) => {
          globalStateStore.set(key, val);
        },
      },
    });

    assert.deepEqual([...registeredCommands.keys()], ['bladeRunner.toggleGlow']);
    assert.equal(createdDecorations.length, 18);
    assert.equal(disposedDecorations.length, 0);
    for (const d of createdDecorations.slice(0, 17)) {
      assert.equal('fontWeight' in d, false);
      assert.equal('fontStyle' in d, false);
      assert.match(
        String(d.textDecoration),
        /^none; -webkit-text-fill-color: if\(media\(color-gamut: p3\) and style\(--vscode-editor-background: #141a28\).*text-shadow: if\(media\(color-gamut: p3\) and style\(--vscode-editor-background: #141a28\)/,
      );
    }
    assert.equal(createdDecorations[17].color, '#606870');
    assert.equal(createdDecorations[17].textDecoration, 'none; text-decoration-color: #606870 !important');
    assert.equal('fontWeight' in createdDecorations[17], false);
    assert.equal('fontStyle' in createdDecorations[17], false);

    // Switching to another dark theme must NOT stay active, and visible editors must be cleared
    // BEFORE decorations are disposed — even via activeColorTheme alone when autoDetectColorScheme is false.
    events.length = 0;
    currentTheme = 'Default Dark Modern';
    activeColorThemeListener?.();
    assert.equal(disposedDecorations.length, 18);
    assert.equal(events.filter((e) => e === 'clear').length, 18);
    assert.equal(events.filter((e) => e === 'dispose').length, 18);
    assert.ok(events.lastIndexOf('clear') < events.indexOf('dispose'));

    // Switching back to Blade Runner rebuilds the 18 decorations.
    currentTheme = 'Blade Runner';
    configListener?.({ affectsConfiguration: (k) => k === 'workbench.colorTheme' });
    assert.equal(createdDecorations.length, 36);

    // Previewing a light theme clears & disposes immediately via ColorThemeKind check.
    activeColorTheme.kind = 1;
    activeColorThemeListener?.();
    assert.equal(disposedDecorations.length, 36);

    ext.deactivate();
    assert.equal(disposedDecorations.length, 36);
  } finally {
    modAny._load = originalLoad;
  }
});

test('bundled dist/extension.js is zero-WASM, splits adjacent brackets/operators, subtracts semantic tokens, converges on edits, and skips unchanged empty buckets', async () => {
  assert.equal(fs.existsSync(path.join(rootDir, 'dist', 'onig.wasm')), false, 'dist/onig.wasm must not be bundled');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'br-glow-test-'));
  const grammarPath = path.join(tmpDir, 'mini.tmLanguage.json');
  fs.writeFileSync(
    grammarPath,
    JSON.stringify({
      scopeName: 'source.mini',
      patterns: [
        { begin: '/\\*', end: '\\*/', name: 'comment.block.mini' },
        { match: '\\b(return|if)\\b', name: 'keyword.control.mini' },
        { match: '\\b[a-z_][a-z0-9_]*(?=\\()', name: 'entity.name.function.mini' },
        { match: '[()\\[\\]{}]+', name: 'meta.brace.round.mini' },
        { match: '[:=!]', name: 'keyword.operator.mini' },
      ],
    }),
  );

  let onDocChangeCb: ((e: unknown) => void) | undefined;
  let onDiagChangeCb: ((e: { uris: Array<{ toString: () => string }> }) => void) | undefined;
  let currentDiagnostics: Array<{
    range: { start: { line: number; character: number }; end: { line: number; character: number } };
    tags?: number[];
  }> = [];
  const modAny = Module as unknown as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = modAny._load;

  const semLegend = {
    tokenTypes: ['variable', 'function'],
    tokenModifiers: ['readonly'],
  };
  // Line 0: `foo(): return` -> mark `foo` (0..3) as crisp `variable` so semantic overrides TM function glow!
  let semData = new Uint32Array([0, 0, 3, 0, 0]);
  const visibleEditors: unknown[] = [];

  modAny._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === 'vscode') {
      return {
        ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
        DecorationRangeBehavior: { ClosedClosed: 1 },
        DiagnosticTag: { Unnecessary: 1, Deprecated: 2 },
        languages: {
          getDiagnostics: () => currentDiagnostics,
          onDidChangeDiagnostics: (cb: (e: { uris: Array<{ toString: () => string }> }) => void) => {
            onDiagChangeCb = cb;
            return { dispose() {} };
          },
        },
        Range: class Range {
          startLine: number;
          startChar: number;
          endLine: number;
          endChar: number;
          constructor(sl: number, sc: number, el: number, ec: number) {
            this.startLine = sl;
            this.startChar = sc;
            this.endLine = el;
            this.endChar = ec;
          }
        },
        extensions: {
          all: [
            {
              extensionPath: tmpDir,
              packageJSON: {
                contributes: {
                  grammars: [{ language: 'mini', scopeName: 'source.mini', path: 'mini.tmLanguage.json' }],
                },
              },
            },
          ],
        },
        window: {
          activeColorTheme: { kind: 2 },
          get visibleTextEditors() {
            return visibleEditors;
          },
          onDidChangeActiveTextEditor: () => ({ dispose() {} }),
          onDidChangeVisibleTextEditors: () => ({ dispose() {} }),
          onDidChangeTextEditorVisibleRanges: () => ({ dispose() {} }),
          onDidChangeActiveColorTheme: () => ({ dispose() {} }),
          createTextEditorDecorationType: (opts: { textDecoration?: string; color?: string }) => ({
            css: opts.color ? `color:${opts.color}` : (opts.textDecoration ?? ''),
            dispose() {},
          }),
          setStatusBarMessage: () => ({ dispose() {} }),
        },
        workspace: {
          onDidChangeTextDocument: (cb: (e: unknown) => void) => {
            onDocChangeCb = cb;
            return { dispose() {} };
          },
          onDidCloseTextDocument: () => ({ dispose() {} }),
          onDidChangeConfiguration: () => ({ dispose() {} }),
          getConfiguration: (section: string) => ({
            get: (key: string, def: unknown) => (section === 'workbench' && key === 'colorTheme' ? 'Blade Runner' : def),
          }),
        },
        commands: {
          registerCommand: () => ({ dispose() {} }),
          executeCommand: async (cmd: string) => {
            if (cmd === 'vscode.provideDocumentSemanticTokensLegend') {
              return semLegend;
            }
            if (cmd === 'vscode.provideDocumentSemanticTokens') {
              return { data: semData };
            }
            return undefined;
          },
        },
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    const req = Module.createRequire(import.meta.url);
    const bundlePath = path.join(rootDir, 'dist', 'extension.js');
    delete req.cache[bundlePath];
    const ext = req(bundlePath) as {
      activate: (ctx: {
        extensionPath: string;
        subscriptions: Array<{ updateEditor?: (e: unknown) => Promise<void>; dispose: () => void }>;
        globalState: { get: <T>(k: string, d: T) => T; update: (k: string, v: unknown) => Promise<void> };
      }) => void;
      deactivate: () => void;
    };

    const ctx = {
      extensionPath: rootDir,
      subscriptions: [] as Array<{ updateEditor?: (e: unknown) => Promise<void>; dispose: () => void }>,
      globalState: { get: <T>(_k: string, d: T) => d, update: async () => {} },
    };
    ext.activate(ctx);
    const controller = ctx.subscriptions[0] as unknown as {
      updateEditor: (e: unknown) => Promise<void>;
    };

    const lines = ['foo(): return', 'bar()'];
    let version = 1;
    const doc = {
      uri: { toString: () => 'file:///mini.mini' },
      languageId: 'mini',
      get version() {
        return version;
      },
      get lineCount() {
        return lines.length;
      },
      lineAt: (i: number) => ({ text: lines[i] }),
    };

    let setCalls = 0;
    const applied = new Map<string, Array<{ startLine: number; startChar: number; endChar: number }>>();
    const editor = {
      document: doc,
      visibleRanges: [{ start: { line: 0 }, end: { line: 1 } }],
      setDecorations(dec: { css: string }, ranges: Array<{ startLine: number; startChar: number; endChar: number }>) {
        setCalls++;
        applied.set(dec.css, ranges);
      },
    };
    visibleEditors.push(editor);

    await controller.updateEditor(editor);

    // 1. Only active buckets received setDecorations (skipped empty buckets!)
    assert.ok(setCalls < 17, `expected bitmask to skip empty buckets, got ${setCalls} calls`);

    const allSpans: Array<{ line: number; text: string; isBracket: boolean }> = [];
    for (const [css, ranges] of applied.entries()) {
      const isBracket = css.includes('oklch(from currentColor');
      for (const r of ranges) {
        allSpans.push({ line: r.startLine, text: lines[r.startLine].slice(r.startChar, r.endChar), isBracket });
      }
    }

    // 2. Semantic crisp `variable` suppressed TM glow on `foo` (line 0), while `bar` (line 1) still glows
    assert.equal(allSpans.some((s) => s.line === 0 && s.text === 'foo'), false);
    assert.equal(allSpans.some((s) => s.line === 1 && s.text === 'bar'), true);
    // 3. Adjacent `():` split into rainbow bracket `()` and fixed blue operator `:`
    assert.equal(allSpans.some((s) => s.line === 0 && s.text === '()' && s.isBracket), true);
    assert.equal(allSpans.some((s) => s.line === 0 && s.text === ':' && !s.isBracket), true);
    assert.equal(allSpans.some((s) => s.line === 0 && s.text === 'return'), true);
    assert.equal(applied.has('color:#606870'), false, 'no dead-code decoration call when no dead/deprecated diagnostics');

    // 3b. Both DiagnosticTag.Unnecessary (`bar()` on line 1) and DiagnosticTag.Deprecated (`return` on line 0)
    //     strip glow and turn full desaturated #606870 dead slate
    currentDiagnostics = [
      {
        range: { start: { line: 1, character: 0 }, end: { line: 1, character: 5 } },
        tags: [1], // Unnecessary
      },
      {
        range: { start: { line: 0, character: 7 }, end: { line: 0, character: 13 } },
        tags: [2], // Deprecated
      },
    ];
    onDiagChangeCb?.({ uris: [doc.uri] });
    await controller.updateEditor(editor);

    const spansWithDiags: Array<{ line: number; text: string }> = [];
    for (const [css, ranges] of applied.entries()) {
      if (css.startsWith('color:')) {
        continue;
      }
      for (const r of ranges) {
        spansWithDiags.push({ line: r.startLine, text: lines[r.startLine].slice(r.startChar, r.endChar) });
      }
    }
    assert.equal(spansWithDiags.some((s) => s.line === 1 && s.text === 'bar'), false, 'Unnecessary diagnostic must strip glow from dead function');
    assert.equal(spansWithDiags.some((s) => s.line === 0 && s.text === 'return'), false, 'Deprecated diagnostic must strip glow');
    assert.equal(spansWithDiags.some((s) => s.line === 0 && s.text === '()'), true, 'unaffected tokens on same line keep glowing');
    assert.equal((applied.get('color:#606870') ?? []).length, 2, 'Both Unnecessary and Deprecated diagnostics must apply #606870 dead slate');

    // 3c. Toggling glow off clears neon glow buckets while keeping #606870 dead-code slate active
    (controller as unknown as { setGlowEnabled: (v: boolean) => void }).setGlowEnabled(false);
    await controller.updateEditor(editor);
    let glowSpansWhenOff = 0;
    for (const [css, ranges] of applied.entries()) {
      if (!css.startsWith('color:')) {
        glowSpansWhenOff += ranges.length;
      }
    }
    assert.equal(glowSpansWhenOff, 0, 'glow buckets must clear when glow is toggled off');
    assert.equal((applied.get('color:#606870') ?? []).length, 2, 'dead-code #606870 slate must remain active when glow is toggled off');
    (controller as unknown as { setGlowEnabled: (v: boolean) => void }).setGlowEnabled(true);
    await controller.updateEditor(editor);

    // Clear diagnostics and verify glow + dead-code decoration restore cleanly
    currentDiagnostics = [];
    await controller.updateEditor(editor);
    assert.equal((applied.get('color:#606870') ?? []).length, 0, 'clearing diagnostics clears #606870 dead-code decoration');

    // 4. Opening a multi-line comment on line 0 propagates downward and suppresses glow on line 1!
    lines[0] = '/* open comment';
    version++;
    semData = new Uint32Array(0);
    onDocChangeCb?.({
      document: doc,
      contentChanges: [{ range: { start: { line: 0 }, end: { line: 0 } }, text: lines[0] }],
    });
    setCalls = 0;
    await controller.updateEditor(editor);

    let remainingGlowing = 0;
    for (const ranges of applied.values()) {
      remainingGlowing += ranges.length;
    }
    assert.equal(remainingGlowing, 0, 'multi-line comment must propagate to suppress glow on line 1');
    assert.ok(setCalls > 0 && setCalls < 17, 'previously active buckets must be cleared without touching untouched buckets');

    // 5. Third paint with no active buckets emits ZERO setDecorations calls
    setCalls = 0;
    await controller.updateEditor(editor);
    assert.equal(setCalls, 0);

    ext.deactivate();
  } finally {
    modAny._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
