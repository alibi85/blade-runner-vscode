import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BLADE_RUNNER_THEME_CSS_GATE,
  GLOW_TIERS,
  buildBracketGlowDecorationCss,
  buildGlowDecorationCss,
  buildTextShadow,
  getAllGlowingColors,
  BRACKET_GLOW_INDEX,
  OPERATOR_BLUE_INDEX,
  YELLOW_SUBTLE_INDEX,
  isBlankRange,
  isBracketRange,
  isBracketText,
  lookupGlowBucketIndex,
  lookupGlowTier,
  normalizeHex,
} from '../src/palette.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('all 5 glow tiers match canonical Blade Runner optical table', () => {
  assert.equal(lookupGlowTier('#72E7CC'), 'WIDEST');
  assert.equal(lookupGlowTier('#20c8b0'), 'WIDEST');
  assert.equal(lookupGlowTier('#FF83A8'), 'STRONG');
  assert.equal(lookupGlowTier('#FF876D'), 'STRONG');
  assert.equal(lookupGlowTier('#FF5266'), 'STRONG');
  assert.equal(lookupGlowTier('#FF0040'), 'STRONG');
  assert.equal(lookupGlowTier('#FFD088'), 'BALANCED');
  assert.equal(lookupGlowTier('#F0B040'), 'BALANCED');
  assert.equal(lookupGlowTier('#FEF998'), 'STRONG');
  assert.equal(lookupGlowTier('#FEF998', false), 'STRONG');
  assert.equal(lookupGlowTier('#FEF998', true), 'SUBTLE');
  assert.equal(lookupGlowTier('#20C8B0', true), 'WIDEST');
  assert.equal(lookupGlowTier('#55A2FF'), 'SHIMMER');
  assert.equal(getAllGlowingColors().length, 15);

  assert.ok(GLOW_TIERS.WIDEST.outerGain > GLOW_TIERS.STRONG.outerGain);
  assert.ok(GLOW_TIERS.STRONG.outerGain > GLOW_TIERS.BALANCED.outerGain);
  assert.ok(GLOW_TIERS.BALANCED.outerGain > GLOW_TIERS.SUBTLE.outerGain);
  assert.ok(GLOW_TIERS.SUBTLE.outerGain > GLOW_TIERS.SHIMMER.outerGain);
});

test('crisp tokens never receive glow', () => {
  const crisp = [
    '#E8EEF5',
    '#AEE6FC',
    '#FCEEA8',
    '#606870',
    '#8090A0',
    '#404850',
    '#FF6090',
    '#141A28',
  ];
  for (const hex of crisp) {
    assert.equal(lookupGlowTier(hex), null, `${hex} must stay crisp`);
    assert.equal(buildTextShadow(hex), null, `${hex} must not produce text-shadow`);
    assert.equal(buildGlowDecorationCss(hex), null, `${hex} must not produce decoration css`);
  }
});

test('buildTextShadow emits deep em-scaled moat stops ahead of Display P3 halos and compensates spread', () => {
  const widest = buildTextShadow('#72E7CC', 1.0, 1.0);
  assert.ok(widest);
  const stops = widest.split(/, (?=0 0 )/);
  // WIDEST at 1.0x: 2 moat + 2 mid outer + 1 soft far outer = 5 stops
  assert.equal(stops.length, 5);
  assert.equal(stops[0], '0 0 0.145em rgba(20, 26, 40, 1)');
  assert.equal(stops[2], '0 0 0.54em color(display-p3 0.39608 1 0.73725 / 0.88)');
  assert.equal(stops[4], '0 0 1.1em color(display-p3 0.39608 1 0.73725 / 0.85)');

  const strong = buildTextShadow('#FF83A8', 1.0, 1.0);
  assert.ok(strong);
  assert.match(strong, /^0 0 0\.145em rgba\(20, 26, 40, 1\)/);
  assert.match(strong, /0 0 0\.58em color\(display-p3 1 0\.38431 0\.48235 \/ 0\.6\)/);
  assert.match(strong, /0 0 1\.05em color\(display-p3 1 0\.38431 0\.48235 \/ 0\.9\)/);

  const tight = buildTextShadow('#72E7CC', 0.9, 0.6);
  assert.ok(tight);
  assert.equal(tight.split(/, (?=0 0 )/).length, 5);

  const yellowStrong = buildTextShadow('#FEF998', 1.0, 1.0, false);
  const yellowSubtle = buildTextShadow('#FEF998', 1.0, 1.0, true);
  assert.ok(yellowStrong && yellowSubtle && yellowStrong !== yellowSubtle);
  assert.match(yellowStrong, /0 0 0\.58em color\(display-p3 .* \/ 0\.6\)/);
  assert.match(yellowSubtle, /0 0 0\.54em color\(display-p3 .* \/ 0\.8\)/);

  assert.equal(buildTextShadow('#72E7CC', 0, 1.0), null);
});

test('buildBracketGlowDecorationCss preserves currentColor and gates on built-in VS Code theme variables', () => {
  assert.equal(isBracketText('('), true);
  assert.equal(isBracketText('[]'), true);
  assert.equal(isBracketText(' } '), true);
  assert.equal(isBracketText(':='), false);
  assert.equal(isBracketText('!='), false);
  assert.equal(isBracketText('${'), false);
  assert.equal(isBracketText(''), false);

  const css = buildBracketGlowDecorationCss(1.0, 1.0);
  assert.ok(css);
  assert.ok(css.includes(`if(media(color-gamut: p3) and ${BLADE_RUNNER_THEME_CSS_GATE}: oklch(from currentColor l calc(c * 1.18) h); else: currentColor)`));
  assert.ok(css.includes(`text-shadow: if(${BLADE_RUNNER_THEME_CSS_GATE}: 0 0 0.075em rgba(20, 26, 40, 1), 0 0 0.075em rgba(20, 26, 40, 1), 0 0 0.38em oklch(from currentColor l calc(c * 1.25) h / 0.7), 0 0 0.58em oklch(from currentColor l calc(c * 1.25) h / 0.15); else: none)`));
  assert.equal(css.includes('bladeRunner-glow'), false);

  assert.equal(buildBracketGlowDecorationCss(0, 1.0), null);
});

test('buildGlowDecorationCss gates Display P3 core fill and shadow on built-in VS Code theme variables', () => {
  const css = buildGlowDecorationCss('#72E7CC', 1.0, 1.0);
  assert.ok(css);
  assert.ok(css.startsWith(`none; -webkit-text-fill-color: if(media(color-gamut: p3) and ${BLADE_RUNNER_THEME_CSS_GATE}: color(display-p3 0.44706 0.90588 0.8); else: currentColor); text-shadow: `));
  assert.ok(css.includes(`; text-shadow: if(${BLADE_RUNNER_THEME_CSS_GATE}: `));
  assert.equal(css.includes('bladeRunner-glow'), false);
});

test('package.json exposes no custom colors or settings, keeps only toggleGlow, and omits theme id for a clean picker entry', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const theme = JSON.parse(fs.readFileSync(path.join(rootDir, 'themes', 'blade-runner-color-theme.json'), 'utf8'));

  assert.equal(pkg.contributes.colors, undefined);
  assert.equal(pkg.contributes.configuration, undefined);
  assert.equal(pkg.contributes.themes[0].id, undefined);
  assert.equal(pkg.contributes.themes[0].label, 'Blade Runner');
  assert.deepEqual(
    pkg.contributes.commands.map((c: { command: string }) => c.command),
    ['bladeRunner.toggleGlow'],
  );

  assert.equal(theme.name, 'Blade Runner');
  assert.equal(theme.type, 'dark');
  assert.equal(theme.semanticHighlighting, true);
  assert.equal(normalizeHex(theme.colors['editor.background']), '#141A28');
  assert.equal(normalizeHex(theme.colors['sideBar.background']), '#101520');
  assert.equal(normalizeHex(theme.colors['titleBar.activeBackground']), '#0C1018');
  assert.equal(normalizeHex(theme.colors['editor.foreground']), '#E8EEF5');
  assert.equal(normalizeHex(theme.colors['editorCursor.foreground']), '#FF2870');
  assert.equal(normalizeHex(theme.colors['editorLineNumber.activeForeground']), '#F0B040');
  assert.equal(normalizeHex(theme.colors['focusBorder']), '#20C8B0');
  assert.equal(normalizeHex(theme.colors['terminal.ansiBlack']), '#3B4658');
  assert.equal(normalizeHex(theme.colors['terminal.ansiBrightGreen']), '#72E7CC');
  assert.equal(normalizeHex(theme.colors['terminal.ansiBrightWhite']), '#FFFFFF');
  assert.deepEqual(
    Object.keys(theme.colors).filter((k) => k.startsWith('bladeRunner.')),
    [],
  );
});

test('compact bucket lookup and zero-allocation range helpers match canonical rules', () => {
  assert.equal(lookupGlowBucketIndex('#72E7CC'), 0);
  assert.equal(lookupGlowBucketIndex('#fef998', false), 13);
  assert.equal(lookupGlowBucketIndex('#fef998', true), YELLOW_SUBTLE_INDEX);
  assert.equal(lookupGlowBucketIndex('#55A2FF'), OPERATOR_BLUE_INDEX);
  assert.equal(lookupGlowBucketIndex('#E8EEF5'), -1);
  assert.equal(lookupGlowBucketIndex(null), -1);
  assert.ok(BRACKET_GLOW_INDEX > YELLOW_SUBTLE_INDEX);

  assert.equal(isBlankRange('   \t  ', 0, 6), true);
  assert.equal(isBlankRange('  x  ', 0, 2), true);
  assert.equal(isBlankRange('  x  ', 0, 5), false);

  assert.equal(isBracketRange('foo(): bar', 3, 5), true);
  assert.equal(isBracketRange('foo(): bar', 3, 6), false);
  assert.equal(isBracketRange(' (!x) ', 1, 2), true);
  assert.equal(isBracketRange(' (!x) ', 1, 3), false);
});
