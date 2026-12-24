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

test('buildTextShadow emits calibrated moat stops ahead of sRGB or Display P3 halos and compensates spread', () => {
  const widestP3 = buildTextShadow('#72E7CC', 1.0, 1.0, false, 'p3');
  assert.ok(widestP3);
  const stops = widestP3.split(/, (?=0 0 )/);
  // WIDEST at 1.0x: 2 moat stops + 1 Display P3 outer stop = 3 stops
  assert.equal(stops.length, 3);
  assert.equal(stops[0], '0 0 0.105em rgba(20, 26, 40, 0.9)');
  assert.equal(stops[2], '0 0 0.72em color(display-p3 0.39608 1 0.73725 / 0.95)');

  const widestSrgb = buildTextShadow('#72E7CC', 1.0, 1.0, false, 'srgb');
  assert.ok(widestSrgb);
  assert.equal(widestSrgb.includes('display-p3'), false);
  assert.match(widestSrgb, /0 0 0\.72em rgba\(101, 255, 188, 0\.95\)/);

  const strong = buildTextShadow('#FF83A8', 1.0, 1.0);
  assert.ok(strong);
  assert.match(strong, /^0 0 0\.105em rgba\(20, 26, 40, 0\.9\)/);
  assert.match(strong, /0 0 0\.7em color\(display-p3 1 0\.38431 0\.48235 \/ 0\.62\)/);

  const boosted = buildTextShadow('#72E7CC', 1.5, 1.0);
  assert.ok(boosted);
  assert.equal(boosted.split(/, (?=0 0 )/).length, 4);

  const yellowStrong = buildTextShadow('#FEF998', 1.0, 1.0, false);
  const yellowSubtle = buildTextShadow('#FEF998', 1.0, 1.0, true);
  assert.ok(yellowStrong && yellowSubtle && yellowStrong !== yellowSubtle);
  assert.match(yellowStrong, /0 0 0\.7em color\(display-p3 .* \/ 0\.62\)/);
  assert.match(yellowSubtle, /0 0 0\.52em color\(display-p3 .* \/ 0\.37\)/);

  assert.equal(buildTextShadow('#72E7CC', 0, 1.0), null);
});

test('buildBracketGlowDecorationCss preserves currentColor and gates sRGB vs P3 on built-in VS Code theme variables', () => {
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
  assert.ok(css.includes(`text-shadow: 0 0 0.085em rgba(20, 26, 40, 0.85), 0 0 0.38em rgb(from currentColor r g b / 0.26);`));
  assert.ok(css.includes(`text-shadow: if(media(color-gamut: p3) and ${BLADE_RUNNER_THEME_CSS_GATE}: 0 0 0.085em rgba(20, 26, 40, 0.85), 0 0 0.38em oklch(from currentColor l calc(c * 1.25) h / 0.26); ${BLADE_RUNNER_THEME_CSS_GATE}: 0 0 0.085em rgba(20, 26, 40, 0.85), 0 0 0.38em rgb(from currentColor r g b / 0.26); else: none)`));
  assert.equal(css.includes('bladeRunner-glow'), false);

  assert.equal(buildBracketGlowDecorationCss(0, 1.0), null);
});

test('buildGlowDecorationCss gates Display P3 core fill and sRGB vs P3 shadow on built-in VS Code theme variables', () => {
  const css = buildGlowDecorationCss('#72E7CC', 1.0, 1.0);
  assert.ok(css);
  assert.ok(css.startsWith(`none; -webkit-text-fill-color: if(media(color-gamut: p3) and ${BLADE_RUNNER_THEME_CSS_GATE}: color(display-p3 0.44706 0.90588 0.8); else: currentColor); text-shadow: 0 0 0.105em rgba(20, 26, 40, 0.9)`));
  assert.ok(css.includes(`; text-shadow: if(media(color-gamut: p3) and ${BLADE_RUNNER_THEME_CSS_GATE}: `));
  assert.ok(css.includes(`; ${BLADE_RUNNER_THEME_CSS_GATE}: `));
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
  assert.equal(normalizeHex(theme.colors['editorCursor.foreground']), '#E8EEF5');
  assert.equal(normalizeHex(theme.colors['editorLineNumber.activeForeground']), '#FCEEA8');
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

function parseHexRgb(hex: string): [number, number, number] {
  const h = hex.replace(/^#/, '');
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ];
}

function compositeHex(fgHex: string, bg: [number, number, number]): [number, number, number] {
  const h = fgHex.replace(/^#/, '');
  const r = Number.parseInt(h.slice(0, 2), 16);
  const g = Number.parseInt(h.slice(2, 4), 16);
  const b = Number.parseInt(h.slice(4, 6), 16);
  const a = h.length === 8 ? Number.parseInt(h.slice(6, 8), 16) / 255 : 1;
  return [
    Math.round(r * a + bg[0] * (1 - a)),
    Math.round(g * a + bg[1] * (1 - a)),
    Math.round(b * a + bg[2] * (1 - a)),
  ];
}

function apcaY(rgb: [number, number, number]): number {
  const r = Math.max(0, Math.min(255, rgb[0])) / 255;
  const g = Math.max(0, Math.min(255, rgb[1])) / 255;
  const b = Math.max(0, Math.min(255, rgb[2])) / 255;
  let Y = 0.2126729 * Math.pow(r, 2.4) + 0.7151522 * Math.pow(g, 2.4) + 0.072175 * Math.pow(b, 2.4);
  if (Y < 0.022) {
    Y += Math.pow(0.022 - Y, 1.414);
  }
  return Y;
}

function apcaLc(txt: [number, number, number], bg: [number, number, number]): number {
  const Yt = apcaY(txt);
  const Yb = apcaY(bg);
  if (Math.abs(Yb - Yt) < 0.0005) {
    return 0;
  }
  if (Yb > Yt) {
    const s = (Math.pow(Yb, 0.56) - Math.pow(Yt, 0.57)) * 1.14;
    return s < 0.1 ? 0 : (s - 0.027) * 100;
  }
  const s = (Math.pow(Yb, 0.65) - Math.pow(Yt, 0.62)) * 1.14;
  return s > -0.1 ? 0 : Math.abs((s + 0.027) * 100);
}

function rgbToLab(rgb: [number, number, number]): [number, number, number] {
  const lin = (c: number) => {
    const v = Math.max(0, Math.min(255, c)) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const r = lin(rgb[0]);
  const g = lin(rgb[1]);
  const b = lin(rgb[2]);
  const X = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const Y = (r * 0.2126729 + g * 0.7151522 + b * 0.072175) / 1.0;
  const Z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X);
  const fy = f(Y);
  const fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function deltaE2000(rgb1: [number, number, number], rgb2: [number, number, number]): number {
  const [L1, a1, b1] = rgbToLab(rgb1);
  const [L2, a2, b2] = rgbToLab(rgb2);
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cbar, 7) / (Math.pow(Cbar, 7) + Math.pow(25, 7))));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const h1p = C1p > 1e-9 ? ((Math.atan2(b1, a1p) * 180) / Math.PI + 360) % 360 : 0;
  const h2p = C2p > 1e-9 ? ((Math.atan2(b2, a2p) * 180) / Math.PI + 360) % 360 : 0;
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
    else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
    else dhp = h2p - h1p + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(((dhp / 2) * Math.PI) / 180);
  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hbp = (h1p + h2p + 360) / 2;
    else hbp = (h1p + h2p - 360) / 2;
  }
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const T =
    1 -
    0.17 * Math.cos(rad(hbp - 30)) +
    0.24 * Math.cos(rad(2 * hbp)) +
    0.32 * Math.cos(rad(3 * hbp + 6)) -
    0.2 * Math.cos(rad(4 * hbp - 63));
  const dtheta = 30 * Math.exp(-Math.pow((hbp - 275) / 25, 2));
  const RC = 2 * Math.sqrt(Math.pow(Cbp, 7) / (Math.pow(Cbp, 7) + Math.pow(25, 7)));
  const SL = 1 + (0.015 * Math.pow(Lbp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbp - 50, 2));
  const SC = 1 + 0.045 * Cbp;
  const SH = 1 + 0.015 * Cbp * T;
  const RT = -Math.sin(rad(2 * dtheta)) * RC;
  return Math.sqrt(
    Math.pow(dLp / SL, 2) + Math.pow(dCp / SC, 2) + Math.pow(dHp / SH, 2) + RT * (dCp / SC) * (dHp / SH),
  );
}

test('glow tier readability invariants prevent moat erosion and Halo blow-out', () => {
  const maxOuterGain: Record<keyof typeof GLOW_TIERS, number> = {
    WIDEST: 1.05,
    STRONG: 0.72,
    BALANCED: 0.58,
    SUBTLE: 0.45,
    SHIMMER: 0.32,
  };
  const minMoatCount: Record<keyof typeof GLOW_TIERS, number> = {
    WIDEST: 2,
    STRONG: 2,
    BALANCED: 2,
    SUBTLE: 2,
    SHIMMER: 1,
  };
  const sampleHex: Record<keyof typeof GLOW_TIERS, [string, boolean]> = {
    WIDEST: ['#72E7CC', false],
    STRONG: ['#FF83A8', false],
    BALANCED: ['#FFD088', false],
    SUBTLE: ['#FEF998', true],
    SHIMMER: ['#55A2FF', false],
  };

  for (const tier of Object.keys(GLOW_TIERS) as Array<keyof typeof GLOW_TIERS>) {
    const spec = GLOW_TIERS[tier];
    assert.ok(spec.moatCount >= minMoatCount[tier], `${tier}: moatCount ${spec.moatCount} < ${minMoatCount[tier]}`);
    assert.ok(spec.moatAlpha >= 0.75 && spec.moatAlpha <= 0.9, `${tier}: moatAlpha ${spec.moatAlpha} outside [0.75, 0.90]`);
    assert.ok(spec.outerRadiusEm <= 0.8, `${tier}: outerRadiusEm ${spec.outerRadiusEm} exceeds 0.80em fog ceiling`);
    assert.ok(spec.outerGain <= maxOuterGain[tier], `${tier}: outerGain ${spec.outerGain} exceeds ${maxOuterGain[tier]}`);

    // Verify emitted CSS text-shadow stops themselves never exceed total energy ceiling
    const [hex, isItalic] = sampleHex[tier];
    const shadow = buildTextShadow(hex, 1.0, 1.0, isItalic, 'p3');
    assert.ok(shadow);
    const haloAlphas = [...shadow.matchAll(/color\(display-p3 [^/]+\/\s*([0-9.]+)\)/g)].map((m) => Number(m[1]));
    const totalEmittedGain = haloAlphas.reduce((sum, a) => sum + a, 0);
    assert.ok(
      totalEmittedGain <= maxOuterGain[tier] + 0.02,
      `${tier}: emitted halo alpha sum ${totalEmittedGain.toFixed(2)} exceeds ceiling ${maxOuterGain[tier]}`,
    );
  }
});

test('theme APCA-W3 readability invariants hold and Find highlights defer to native VS Code defaults', () => {
  const theme = JSON.parse(fs.readFileSync(path.join(rootDir, 'themes', 'blade-runner-color-theme.json'), 'utf8'));
  const colors = theme.colors as Record<string, string>;
  const bg = parseHexRgb(colors['editor.background']);
  const activeLine = parseHexRgb(colors['editor.lineHighlightBackground']);

  const coreSyntax: Array<[string, [number, number, number]]> = [
    ['foreground', parseHexRgb(colors['editor.foreground'])],
    ['string', parseHexRgb('#FCEEA8')],
    ['builtin', parseHexRgb('#FEF998')],
    ['property', parseHexRgb('#AEE6FC')],
    ['type', parseHexRgb('#FFD088')],
    ['function', parseHexRgb('#72E7CC')],
  ];
  const accentSyntax: Array<[string, [number, number, number]]> = [
    ['keyword', parseHexRgb('#FF83A8')],
    ['type.builtin', parseHexRgb('#FF876D')],
  ];

  for (const [name, rgb] of coreSyntax) {
    assert.ok(apcaLc(rgb, bg) >= 75, `base ${name} APCA |Lc| < 75`);
  }
  for (const [name, rgb] of accentSyntax) {
    assert.ok(apcaLc(rgb, bg) >= 54, `base ${name} APCA |Lc| < 54`);
  }

  // Native Find highlighting: do not override VS Code built-in dark Find colors
  for (const key of [
    'editor.findMatchBackground',
    'editor.findMatchBorder',
    'editor.findMatchHighlightBackground',
    'editor.findMatchHighlightBorder',
    'editor.findRangeHighlightBackground',
    'editorOverviewRuler.findMatchForeground',
    'peekViewEditor.matchHighlightBackground',
    'peekViewResult.matchHighlightBackground',
    'minimap.findMatchHighlight',
  ]) {
    assert.equal(colors[key], undefined, `${key} should stay unset so VS Code uses native Find highlighting`);
  }

  // Verify selection highlight maintains clear perceptual separation from editor background
  const selectionBg = compositeHex(colors['editor.selectionBackground'], bg);
  assert.ok(deltaE2000(bg, selectionBg) >= 10, `ΔE00(bg, selection) < 10`);

  assert.ok(
    apcaLc(parseHexRgb(colors['editorLineNumber.activeForeground']), activeLine) >= 75,
    'active line number APCA |Lc| < 75',
  );
});
