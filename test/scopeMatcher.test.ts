import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BladeRunnerScopeMatcher, SEMANTIC_CRISP, SEMANTIC_NO_MATCH, type ThemeDefinition } from '../src/scopeMatcher.ts';
import { lookupGlowBucketIndex } from '../src/palette.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const themeDef = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'themes', 'blade-runner-color-theme.json'), 'utf8'),
) as ThemeDefinition;

const matcher = new BladeRunnerScopeMatcher(themeDef);

test('TextMate scope resolution maps glowing syntax tokens accurately (including Go builtins & brackets)', () => {
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'entity.name.function.ts']), '#72E7CC');
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'keyword.control.flow.ts']), '#FF83A8');
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'support.type.primitive.ts']), '#FF876D');
  assert.equal(matcher.resolveTextMateGlowColor(['source.go', 'keyword.type.go']), '#FF83A8');
  assert.equal(matcher.resolveTextMateGlowColor(['source.go', 'storage.type.string.go']), '#FF876D');
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'constant.numeric.decimal.ts']), '#FF5266');
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'entity.name.type.interface.ts']), '#FFD088');
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'constant.language.boolean.true.ts']), '#FEF998');
  assert.equal(matcher.resolveTextMateGlowColor(['source.go', 'entity.name.function.support.builtin.go']), '#FEF998');
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'keyword.operator.assignment.ts']), '#55A2FF');
  assert.equal(matcher.resolveTextMateGlowColor(['source.go', 'punctuation.definition.begin.bracket.curly.go']), '#55A2FF');
  assert.equal(matcher.resolveTextMateGlowColor(['source.go', 'punctuation.definition.end.bracket.round.go']), '#55A2FF');
  assert.equal(matcher.resolveTextMateGlowColor(['text.html.markdown', 'markup.heading.markdown']), '#72E7CC');
  assert.equal(matcher.resolveTextMateGlowColor(['text.html.markdown', 'markup.bold.markdown']), '#FF876D');
  assert.equal(matcher.resolveTextMateGlowColor(['text.html.markdown', 'markup.italic.markdown']), '#FF5266');
});

test('TextMate scope resolution keeps variables, properties, strings, comments, and delimiters crisp', () => {
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'comment.line.double-slash.ts']), null);
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'string.quoted.double.ts']), null);
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'variable.other.readwrite.ts']), null);
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'variable.other.property.ts']), null);
  assert.equal(matcher.resolveTextMateGlowColor(['source.ts', 'punctuation.separator.comma.ts']), null);
  assert.equal(matcher.resolveTextMateGlowColor(['source.go', 'punctuation.other.period.go']), null);
  assert.equal(matcher.resolveTextMateColor(['source.go', 'punctuation.other.comma.go']), '#8090A0');
  assert.equal(matcher.resolveTextMateGlowColor(['source.json', 'support.type.property-name.json']), null);
});

test('TextMate specificity prefers deepest scope and longer prefix (string escape inside string)', () => {
  assert.equal(
    matcher.resolveTextMateGlowColor([
      'source.ts',
      'string.quoted.double.ts',
      'constant.character.escape.ts',
    ]),
    '#FEF998',
  );
  assert.equal(
    matcher.resolveTextMateColor(['source.ts', 'support.type.primitive.ts']),
    '#FF876D',
  );
});

test('LSP semantic token resolution maps glowing & crisp tokens cleanly', () => {
  assert.equal(matcher.resolveSemanticGlowColor('function', []), '#72E7CC');
  assert.equal(matcher.resolveSemanticGlowColor('method', ['declaration']), '#72E7CC');
  assert.equal(matcher.resolveSemanticGlowColor('function', ['defaultLibrary']), '#FEF998');
  assert.equal(matcher.resolveSemanticGlowColor('class', []), '#FFD088');
  assert.equal(matcher.resolveSemanticGlowColor('type', ['defaultLibrary']), '#FF876D');
  assert.equal(matcher.resolveSemanticGlowColor('decorator', []), '#FEF998');
  assert.equal(matcher.resolveSemanticColor('variable', ['readonly']), '#E8EEF5');
  assert.equal(matcher.resolveSemanticGlowColor('variable', ['readonly']), null);
  assert.equal(matcher.resolveSemanticGlowColor('variable', ['readonly', 'defaultLibrary']), '#FEF998');

  assert.equal(matcher.resolveSemanticColor('variable', []), '#E8EEF5');
  assert.equal(matcher.resolveSemanticGlowColor('variable', []), null);
  assert.equal(matcher.resolveSemanticColor('property', []), '#AEE6FC');
  assert.equal(matcher.resolveSemanticGlowColor('property', []), null);
  assert.equal(matcher.resolveSemanticGlowColor('string', ['format']), '#FEF998');
  assert.equal(matcher.resolveSemanticGlowColor('namespace', [], 'rust'), '#FFD088');
  assert.equal(matcher.resolveSemanticGlowColor('namespace', [], 'go'), '#FFD088');
  assert.equal(matcher.resolveSemanticColor('parameter', []), '#E8EEF5');
  assert.equal(matcher.resolveSemanticGlowColor('parameter', []), null);
  assert.equal(matcher.resolveSemanticColor('string', []), '#FCEEA8');
  assert.equal(matcher.resolveSemanticGlowColor('string', []), null);
});

test('italic attributes and decorators resolve distinctly from upright yellow built-ins', () => {
  assert.deepEqual(
    matcher.resolveTextMateGlowToken(['source.go', 'entity.name.function.support.builtin.go']),
    { color: '#FEF998', italic: false },
  );
  assert.deepEqual(
    matcher.resolveTextMateGlowToken(['source.python', 'meta.decorator.python']),
    { color: '#FEF998', italic: true },
  );
  assert.deepEqual(
    matcher.resolveSemanticToken('function', ['defaultLibrary']),
    { color: '#FEF998', italic: false },
  );
  assert.deepEqual(
    matcher.resolveSemanticToken('decorator', []),
    { color: '#FEF998', italic: true },
  );
});

test('compiled semantic lookup matches resolveSemanticToken across modifiers and languages', () => {
  const legend = {
    tokenTypes: ['function', 'variable', 'property', 'decorator', 'namespace', 'unknownType'],
    tokenModifiers: ['declaration', 'readonly', 'defaultLibrary', 'deprecated'],
  };
  for (const lang of ['typescript', 'rust', 'go']) {
    const lookup = matcher.compileSemanticLookup(legend, lang);
    for (let ti = 0; ti < legend.tokenTypes.length; ti++) {
      for (let mask = 0; mask < 16; mask++) {
        const mods: string[] = [];
        for (let b = 0; b < legend.tokenModifiers.length; b++) {
          if ((mask & (1 << b)) !== 0) {
            mods.push(legend.tokenModifiers[b]);
          }
        }
        const expected = matcher.resolveSemanticToken(legend.tokenTypes[ti], mods, lang);
        const expectedBucket = expected ? lookupGlowBucketIndex(expected.color, expected.italic) : SEMANTIC_NO_MATCH;
        assert.equal(
          lookup(ti, mask),
          expectedBucket,
          `mismatch for ${lang} ${legend.tokenTypes[ti]} [${mods.join(',')}]`,
        );
      }
    }
    assert.equal(lookup(-1, 0), SEMANTIC_NO_MATCH);
    assert.equal(lookup(999, 0), SEMANTIC_NO_MATCH);
  }
  const tsLookup = matcher.compileSemanticLookup(legend, 'typescript');
  // variable.readonly is crisp (-1), variable.readonly.defaultLibrary glows yellow
  assert.equal(tsLookup(1, 1 << 1), SEMANTIC_CRISP);
  assert.equal(tsLookup(1, (1 << 1) | (1 << 2)), lookupGlowBucketIndex('#FEF998', false));
  // Any deprecated symbol (including deprecated stdlib functions or unknown types) goes muted crisp (-1)
  assert.equal(matcher.resolveSemanticColor('function', ['deprecated']), '#606870');
  assert.equal(matcher.resolveSemanticGlowColor('function', ['deprecated']), null);
  assert.equal(matcher.resolveSemanticColor('function', ['defaultLibrary', 'deprecated']), '#606870');
  assert.equal(matcher.resolveSemanticGlowColor('function', ['defaultLibrary', 'deprecated']), null);
  assert.equal(matcher.resolveSemanticColor('unknownType', ['deprecated']), '#606870');
  assert.equal(tsLookup(0, 1 << 3), SEMANTIC_CRISP);
  assert.equal(tsLookup(0, (1 << 2) | (1 << 3)), SEMANTIC_CRISP);
  assert.equal(tsLookup(5, 1 << 3), SEMANTIC_CRISP);
});
