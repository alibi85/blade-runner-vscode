import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'node:module';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('bundled dist/extension.js activates only on alibi85.blade-runner, clears before disposing on theme switch, and disposes cleanly', () => {
  const events: string[] = [];
  const createdDecorations: Array<Record<string, unknown>> = [];
  const disposedDecorations: Array<Record<string, unknown>> = [];
  const registeredCommands = new Map<string, () => Promise<void> | void>();
  const globalStateStore = new Map<string, unknown>();
  let activeColorThemeListener: (() => void) | undefined;
  let configListener: ((e: { affectsConfiguration: (k: string) => boolean }) => void) | undefined;
  let currentTheme = 'alibi85.blade-runner';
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
    assert.equal(createdDecorations.length, 19);
    assert.equal(disposedDecorations.length, 0);
    for (const d of createdDecorations) {
      assert.equal('fontWeight' in d, false);
      assert.equal('fontStyle' in d, false);
      assert.match(
        String(d.textDecoration),
        /^none; -webkit-text-fill-color: if\(media\(color-gamut: p3\) and style\(--vscode-editor-background: #141a28\).*text-shadow: if\(style\(--vscode-editor-background: #141a28\)/,
      );
    }

    // Switching to another theme with the same display label ("Blade Runner") must NOT stay active,
    // and visible editors must be cleared BEFORE decorations are disposed — even via activeColorTheme
    // alone when autoDetectColorScheme is false.
    events.length = 0;
    currentTheme = 'Blade Runner';
    activeColorThemeListener?.();
    assert.equal(disposedDecorations.length, 19);
    assert.equal(events.filter((e) => e === 'clear').length, 19);
    assert.equal(events.filter((e) => e === 'dispose').length, 19);
    assert.ok(events.lastIndexOf('clear') < events.indexOf('dispose'));

    // Switching back to alibi85.blade-runner rebuilds the 19 decorations.
    currentTheme = 'alibi85.blade-runner';
    configListener?.({ affectsConfiguration: (k) => k === 'workbench.colorTheme' });
    assert.equal(createdDecorations.length, 38);

    // Previewing a light theme clears & disposes immediately via ColorThemeKind check.
    activeColorTheme.kind = 1;
    activeColorThemeListener?.();
    assert.equal(disposedDecorations.length, 38);

    ext.deactivate();
    assert.equal(disposedDecorations.length, 38);
  } finally {
    modAny._load = originalLoad;
  }
});
