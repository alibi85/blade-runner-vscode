export type GlowTier = 'WIDEST' | 'STRONG' | 'BALANCED' | 'SUBTLE' | 'SHIMMER';

export interface GlowSpec {
  readonly tier: GlowTier;
  readonly moatCount: number;
  readonly moatRadiusEm: number;
  readonly moatAlpha: number;
  readonly outerRadiusEm: number;
  readonly outerGain: number;
  readonly farRadiusEm: number;
  readonly farGain: number;
}

export interface GlowColorEntry {
  readonly id: string;
  readonly hex: string;
  readonly shadowHex: string;
  readonly tier: GlowTier;
}

export const BLADE_RUNNER_BG = '#141A28';
export const BLADE_RUNNER_THEME_CSS_GATE =
  'style(--vscode-editor-background: #141a28) and style(--vscode-focusBorder: #20c8b0) and style(--vscode-editorCursor-foreground: #ff2870)';
export const BRACKET_GLOW_KEY = 'BRACKET';

/**
 * Programmatically calibrated optical halo parameters for Chromium CSS text-shadow.
 *
 * Fitted in Headless Chrome (Skia text-shadow Gaussian kernel + sRGB SrcOver)
 * against Meslo Glow's exact 5-tier formula (`cloud * (1 - moat)`) and verified
 * at 4x pixel zoom against live Zed + Meslo Glow:
 *
 * - CSS paints `text-shadow` back-to-front, so stacking tight, full-opacity
 *   `#141A28` moat stops (`0.125–0.160em`) FIRST carves a crisp dark channel
 *   around every glyph contour, keeping letters sharply separated from the glow.
 * - On Display P3 screens (macOS Retina, Studio Display, wide-gamut OLED),
 *   Electron maps sRGB hexes inward into P3, muting neon tokens. Using CSS
 *   `color(display-p3 ...)` gated by `media(color-gamut: p3)` and VS Code's
 *   built-in theme variables renders exact raw P3 neon
 *   matching Zed while staying 100% zero-bleed during live theme previews and
 *   untouched on standard sRGB monitors.
 * - Radii are specified in `em` units so the halo scales proportionally with the
 *   user's `editor.fontSize`, matching Meslo Glow's `ppem * r` scaling.
 */
export const GLOW_TIERS: Record<GlowTier, GlowSpec> = {
  WIDEST: {
    tier: 'WIDEST',
    moatCount: 2,
    moatRadiusEm: 0.145,
    moatAlpha: 1.0,
    outerRadiusEm: 0.54,
    outerGain: 1.76,
    farRadiusEm: 1.1,
    farGain: 0.85,
  },
  STRONG: {
    tier: 'STRONG',
    moatCount: 2,
    moatRadiusEm: 0.145,
    moatAlpha: 1.0,
    outerRadiusEm: 0.58,
    outerGain: 1.2,
    farRadiusEm: 1.05,
    farGain: 0.9,
  },
  BALANCED: {
    tier: 'BALANCED',
    moatCount: 2,
    moatRadiusEm: 0.14,
    moatAlpha: 1.0,
    outerRadiusEm: 0.46,
    outerGain: 0.85,
    farRadiusEm: 0.95,
    farGain: 0.75,
  },
  SUBTLE: {
    tier: 'SUBTLE',
    moatCount: 2,
    moatRadiusEm: 0.125,
    moatAlpha: 1.0,
    outerRadiusEm: 0.54,
    outerGain: 0.8,
    farRadiusEm: 0.85,
    farGain: 0.4,
  },
  SHIMMER: {
    tier: 'SHIMMER',
    moatCount: 2,
    moatRadiusEm: 0.075,
    moatAlpha: 1.0,
    outerRadiusEm: 0.38,
    outerGain: 0.7,
    farRadiusEm: 0.58,
    farGain: 0.15,
  },
};

/**
 * Exact 5-tier selective glow table shared with meslo-glow, blade-runner.nvim,
 * and blade-runner-jetbrains. Any color NOT in this table (variables #E8EEF5,
 * properties #AEE6FC, strings #FCEEA8, comments #606870, delimiters #8090A0,
 * link text #FF6090) renders 100% crisp with zero glow.
 *
 * `hex` is the canonical Blade Runner foreground color matched in the theme;
 * `shadowHex` is the linear-light-compensated shadow color for Chromium sRGB
 * compositing over `#141A28`.
 */
export const GLOW_COLOR_ENTRIES: readonly GlowColorEntry[] = [
  // WIDEST — teal / cyan / green accents
  { id: 'teal', hex: '#72E7CC', shadowHex: '#65FFBC', tier: 'WIDEST' },
  { id: 'green', hex: '#34BA9A', shadowHex: '#2CFFA2', tier: 'WIDEST' },
  { id: 'cyan', hex: '#1DB6BD', shadowHex: '#1AFFE8', tier: 'WIDEST' },
  { id: 'accent', hex: '#20C8B0', shadowHex: '#1AFFB5', tier: 'WIDEST' },

  // STRONG — pink / coral / red / neon magenta / diagnostics
  { id: 'pink', hex: '#FF83A8', shadowHex: '#FF627B', tier: 'STRONG' },
  { id: 'coral', hex: '#FF876D', shadowHex: '#FF664A', tier: 'STRONG' },
  { id: 'red', hex: '#FF5266', shadowHex: '#FF3745', tier: 'STRONG' },
  { id: 'warning', hex: '#EB4614', shadowHex: '#FF3123', tier: 'STRONG' },
  { id: 'error', hex: '#FF0040', shadowHex: '#FF1530', tier: 'STRONG' },
  { id: 'cursor', hex: '#FF2870', shadowHex: '#FF1F4C', tier: 'STRONG' },
  { id: 'ansiRed', hex: '#F2245C', shadowHex: '#FF1D40', tier: 'STRONG' },

  // BALANCED — gold / amber
  { id: 'gold', hex: '#FFD088', shadowHex: '#FFB85F', tier: 'BALANCED' },
  { id: 'amber', hex: '#F0B040', shadowHex: '#FF9D31', tier: 'BALANCED' },

  // Yellow — upright builtins/booleans/constants are STRONG (matching Zed 475);
  // italic annotations/decorators/pseudo-selectors resolve to SUBTLE (465).
  { id: 'yellow', hex: '#FEF998', shadowHex: '#FFEB6D', tier: 'STRONG' },

  // SHIMMER — electric blue operators & brackets
  { id: 'blue', hex: '#55A2FF', shadowHex: '#4299FF', tier: 'SHIMMER' },
];

export const YELLOW_SUBTLE_KEY = '#FEF998:italic';

const COLOR_BY_HEX: ReadonlyMap<string, GlowColorEntry> = new Map(
  GLOW_COLOR_ENTRIES.map((e) => [e.hex, e]),
);

const BUCKET_INDEX_BY_HEX: ReadonlyMap<string, number> = new Map(
  GLOW_COLOR_ENTRIES.map((e, idx) => [e.hex, idx]),
);

export const YELLOW_SUBTLE_INDEX = GLOW_COLOR_ENTRIES.length;
export const BRACKET_GLOW_INDEX = GLOW_COLOR_ENTRIES.length + 1;
export const GLOW_BUCKET_COUNT = GLOW_COLOR_ENTRIES.length + 2;
export const OPERATOR_BLUE_INDEX = BUCKET_INDEX_BY_HEX.get('#55A2FF')!;

export function normalizeHex(hex: string): string {
  const trimmed = hex.trim().toUpperCase();
  if (trimmed.length === 9 && trimmed.startsWith('#')) {
    return trimmed.slice(0, 7);
  }
  return trimmed;
}

export function lookupGlowEntry(hex: string | undefined | null): GlowColorEntry | null {
  if (!hex) {
    return null;
  }
  return COLOR_BY_HEX.get(normalizeHex(hex)) ?? null;
}

export function lookupGlowTier(hex: string | undefined | null, isItalic = false): GlowTier | null {
  const entry = lookupGlowEntry(hex);
  if (!entry) {
    return null;
  }
  if (entry.hex === '#FEF998' && isItalic) {
    return 'SUBTLE';
  }
  return entry.tier;
}

/**
 * Resolves a normalized or raw hex color + italic flag to its compact bucket
 * index (`0..15`), or `-1` when crisp (non-glowing).
 */
export function lookupGlowBucketIndex(hex: string | undefined | null, isItalic = false): number {
  if (!hex) {
    return -1;
  }
  const norm = normalizeHex(hex);
  const idx = BUCKET_INDEX_BY_HEX.get(norm);
  if (idx === undefined) {
    return -1;
  }
  if (norm === '#FEF998' && isItalic) {
    return YELLOW_SUBTLE_INDEX;
  }
  return idx;
}

export function getAllGlowingColors(): readonly string[] {
  return GLOW_COLOR_ENTRIES.map((e) => e.hex);
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex).replace(/^#/, '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function fmt(v: number, digits = 3): string {
  return Number(v.toFixed(digits)).toString();
}

function hexToP3Channels(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return `${fmt(r / 255, 5)} ${fmt(g / 255, 5)} ${fmt(b / 255, 5)}`;
}

/**
 * Builds calibrated CSS `text-shadow` stops matching Meslo Glow's 5-tier
 * optical profile (deep tight `#141A28` sharpening moat over a Display P3
 * linear-light-compensated `em`-scaled outer halo).
 */
export function buildTextShadow(
  hex: string,
  intensity = 1.0,
  spread = 1.0,
  isItalic = false,
): string | null {
  const entry = lookupGlowEntry(hex);
  const tier = lookupGlowTier(hex, isItalic);
  if (!entry || !tier) {
    return null;
  }
  const effIntensity = clamp(intensity, 0.0, 2.0);
  if (effIntensity <= 0.001) {
    return null;
  }
  const effSpread = clamp(spread, 0.5, 1.5);
  const spec = GLOW_TIERS[tier];

  // Keep the sharpening moat tight around glyph contours regardless of spread,
  // and fade it smoothly only when intensity is dialed below 1.0.
  const moatRadiusEm = spec.moatRadiusEm * (0.85 + 0.15 * effSpread);
  const moatAlpha = clamp(spec.moatAlpha * Math.min(1.0, effIntensity), 0.0, 1.0);

  // Compensate outer gain when spread shrinks/grows so tightening spread reduces
  // halo radius cleanly instead of concentrating Gaussian energy into dense fog.
  const outerRadiusEm = spec.outerRadiusEm * effSpread;
  const farRadiusEm = spec.farRadiusEm * effSpread;
  const spreadGainComp = Math.pow(effSpread, 0.85);
  const totalOuterGain = spec.outerGain * effIntensity * spreadGainComp;
  const outerCount = Math.max(1, Math.min(4, Math.ceil(totalOuterGain)));
  const outerPassAlpha = clamp(totalOuterGain / outerCount, 0.0, 1.0);

  const totalFarGain = spec.farGain * effIntensity * spreadGainComp;
  const farCount = totalFarGain > 0.001 ? Math.max(1, Math.min(2, Math.ceil(totalFarGain))) : 0;
  const farPassAlpha = farCount > 0 ? clamp(totalFarGain / farCount, 0.0, 1.0) : 0;

  const stops: string[] = [];
  const [mr, mg, mb] = hexToRgb(BLADE_RUNNER_BG);
  const moatStop = `0 0 ${fmt(moatRadiusEm)}em rgba(${mr}, ${mg}, ${mb}, ${fmt(moatAlpha, 2)})`;
  for (let i = 0; i < spec.moatCount; i++) {
    stops.push(moatStop);
  }

  const p3Shadow = hexToP3Channels(entry.shadowHex);
  const outerStop = `0 0 ${fmt(outerRadiusEm)}em color(display-p3 ${p3Shadow} / ${fmt(outerPassAlpha, 2)})`;
  for (let i = 0; i < outerCount; i++) {
    stops.push(outerStop);
  }
  if (farCount > 0) {
    const farStop = `0 0 ${fmt(farRadiusEm)}em color(display-p3 ${p3Shadow} / ${fmt(farPassAlpha, 2)})`;
    for (let i = 0; i < farCount; i++) {
      stops.push(farStop);
    }
  }

  return stops.join(', ');
}

/**
 * Builds the full `textDecoration` CSS value for a glowing token class.
 *
 * Gates both Display P3 core fill and glow shadow on Blade Runner's exact
 * built-in VS Code CSS variables (`--vscode-editor-background`,
 * `--vscode-focusBorder`, `--vscode-editorCursor-foreground`) via CSS `if()`
 * so previewing another theme in the Color Theme picker drops glow in the exact
 * same frame without polluting `contributes.colors` in the Marketplace UI.
 * Includes a plain `text-shadow` declaration ahead of `if()` so older Chromium
 * builds without CSS `if()` still render glow (JS-gated to Blade Runner).
 */
export function buildGlowDecorationCss(
  hex: string,
  intensity = 1.0,
  spread = 1.0,
  isItalic = false,
): string | null {
  const entry = lookupGlowEntry(hex);
  if (!entry) {
    return null;
  }
  const stops = buildTextShadow(hex, intensity, spread, isItalic);
  if (!stops) {
    return null;
  }
  const p3Core = hexToP3Channels(entry.hex);
  const p3Fill = `if(media(color-gamut: p3) and ${BLADE_RUNNER_THEME_CSS_GATE}: color(display-p3 ${p3Core}); else: currentColor)`;
  const gatedShadow = `if(${BLADE_RUNNER_THEME_CSS_GATE}: ${stops}; else: none)`;
  return `none; -webkit-text-fill-color: ${p3Fill}; text-shadow: ${stops}; text-shadow: ${gatedShadow}`;
}

function isWhitespaceCode(c: number): boolean {
  return c === 32 || c === 9 || c === 10 || c === 13 || c === 11 || c === 12 || c === 160 || c === 0xfeff;
}

/**
 * Zero-allocation check for whether `text[start..end)` contains only whitespace.
 */
export function isBlankRange(text: string, start: number, end: number): boolean {
  const clampedEnd = end < text.length ? end : text.length;
  for (let i = start; i < clampedEnd; i++) {
    const c = text.charCodeAt(i);
    if (!isWhitespaceCode(c)) {
      if (c > 127 && /\s/.test(text[i])) {
        continue;
      }
      return false;
    }
  }
  return true;
}

/**
 * Zero-allocation check for whether the trimmed slice `text[start..end)`
 * consists solely of bracket characters `()[]{}`.
 */
export function isBracketRange(text: string, start: number, end: number): boolean {
  let s = start;
  let e = end < text.length ? end : text.length;
  while (s < e && isWhitespaceCode(text.charCodeAt(s))) {
    s++;
  }
  while (e > s && isWhitespaceCode(text.charCodeAt(e - 1))) {
    e--;
  }
  if (s >= e) {
    return false;
  }
  for (let i = s; i < e; i++) {
    const c = text.charCodeAt(i);
    if (c !== 40 && c !== 41 && c !== 91 && c !== 93 && c !== 123 && c !== 125) {
      return false;
    }
  }
  return true;
}

/**
 * Returns true when a trimmed token segment consists solely of bracket characters
 * so bracket-pair colorization depth colors are preserved via `currentColor`.
 */
export function isBracketText(text: string): boolean {
  return isBracketRange(text, 0, text.length);
}

/**
 * Builds the decoration CSS for rainbow-colored brackets (`()`, `[]`, `{}`).
 *
 * Unlike fixed-color token decorations, brackets inherit VS Code's depth-based
 * `editorBracketHighlight.foreground1..6` via `currentColor`, boost chroma into
 * Display P3 with `oklch(from currentColor ...)`, and emit a matching-color
 * SHIMMER halo gated on Blade Runner's built-in VS Code CSS variables.
 */
export function buildBracketGlowDecorationCss(
  intensity = 1.0,
  spread = 1.0,
): string | null {
  const effIntensity = clamp(intensity, 0.0, 2.0);
  if (effIntensity <= 0.001) {
    return null;
  }
  const effSpread = clamp(spread, 0.5, 1.5);
  const spec = GLOW_TIERS.SHIMMER;

  const moatRadiusEm = spec.moatRadiusEm * (0.85 + 0.15 * effSpread);
  const moatAlpha = clamp(spec.moatAlpha * Math.min(1.0, effIntensity), 0.0, 1.0);
  const outerRadiusEm = spec.outerRadiusEm * effSpread;
  const farRadiusEm = spec.farRadiusEm * effSpread;
  const spreadGainComp = Math.pow(effSpread, 0.85);
  const totalOuterGain = spec.outerGain * effIntensity * spreadGainComp;
  const outerCount = Math.max(1, Math.min(4, Math.ceil(totalOuterGain)));
  const outerPassAlpha = clamp(totalOuterGain / outerCount, 0.0, 1.0);
  const totalFarGain = spec.farGain * effIntensity * spreadGainComp;
  const farCount = totalFarGain > 0.001 ? Math.max(1, Math.min(2, Math.ceil(totalFarGain))) : 0;
  const farPassAlpha = farCount > 0 ? clamp(totalFarGain / farCount, 0.0, 1.0) : 0;

  const stops: string[] = [];
  const [mr, mg, mb] = hexToRgb(BLADE_RUNNER_BG);
  const moatStop = `0 0 ${fmt(moatRadiusEm)}em rgba(${mr}, ${mg}, ${mb}, ${fmt(moatAlpha, 2)})`;
  for (let i = 0; i < spec.moatCount; i++) {
    stops.push(moatStop);
  }
  const outerStop = `0 0 ${fmt(outerRadiusEm)}em oklch(from currentColor l calc(c * 1.25) h / ${fmt(outerPassAlpha, 2)})`;
  for (let i = 0; i < outerCount; i++) {
    stops.push(outerStop);
  }
  if (farCount > 0) {
    const farStop = `0 0 ${fmt(farRadiusEm)}em oklch(from currentColor l calc(c * 1.25) h / ${fmt(farPassAlpha, 2)})`;
    for (let i = 0; i < farCount; i++) {
      stops.push(farStop);
    }
  }
  const joined = stops.join(', ');
  const p3Fill = `if(media(color-gamut: p3) and ${BLADE_RUNNER_THEME_CSS_GATE}: oklch(from currentColor l calc(c * 1.18) h); else: currentColor)`;
  const gatedShadow = `if(${BLADE_RUNNER_THEME_CSS_GATE}: ${joined}; else: none)`;
  return `none; -webkit-text-fill-color: ${p3Fill}; text-shadow: ${joined}; text-shadow: ${gatedShadow}`;
}
