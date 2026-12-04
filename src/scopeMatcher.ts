import { lookupGlowTier, normalizeHex } from './palette.ts';

export interface ThemeTokenRule {
  readonly name?: string;
  readonly scope?: string | readonly string[];
  readonly settings: {
    readonly foreground?: string;
    readonly fontStyle?: string;
  };
}

export type SemanticTokenColorEntry =
  | string
  | {
      readonly foreground?: string;
      readonly fontStyle?: string;
    };

export interface ThemeDefinition {
  readonly tokenColors?: readonly ThemeTokenRule[];
  readonly semanticTokenColors?: Readonly<Record<string, SemanticTokenColorEntry>>;
}

export interface ResolvedToken {
  readonly color: string;
  readonly italic: boolean;
}

interface CompiledSelector {
  readonly parts: readonly string[];
  readonly foreground: string;
  readonly italic: boolean;
  readonly ruleOrder: number;
}

interface CompiledSemanticRule {
  readonly tokenType: string;
  readonly modifiers: readonly string[];
  readonly language?: string;
  readonly foreground: string;
  readonly italic: boolean;
}

function isItalicStyle(fontStyle: string | undefined): boolean {
  return typeof fontStyle === 'string' && /\bitalic\b/i.test(fontStyle);
}

function scopeMatchesPrefix(scope: string, selector: string): boolean {
  if (scope === selector) {
    return true;
  }
  return scope.length > selector.length && scope.startsWith(selector) && scope.charCodeAt(selector.length) === 46; // '.'
}

function matchDescendantSelector(scopes: readonly string[], parts: readonly string[]): { depth: number; leafLen: number; totalLen: number } | null {
  if (parts.length === 0 || scopes.length === 0) {
    return null;
  }
  const leaf = parts[parts.length - 1];
  // Match leaf from deepest scope outward (highest stack index wins in TextMate)
  for (let i = scopes.length - 1; i >= 0; i--) {
    if (!scopeMatchesPrefix(scopes[i], leaf)) {
      continue;
    }
    if (parts.length === 1) {
      return { depth: i, leafLen: leaf.length, totalLen: leaf.length };
    }
    // Verify ancestor parts appear in order at strictly smaller stack indices
    let partIdx = parts.length - 2;
    let totalLen = leaf.length;
    for (let j = i - 1; j >= 0 && partIdx >= 0; j--) {
      if (scopeMatchesPrefix(scopes[j], parts[partIdx])) {
        totalLen += parts[partIdx].length;
        partIdx--;
      }
    }
    if (partIdx < 0) {
      return { depth: i, leafLen: leaf.length, totalLen };
    }
  }
  return null;
}

export class BladeRunnerScopeMatcher {
  private readonly selectors: readonly CompiledSelector[];
  private readonly semanticRules: readonly CompiledSemanticRule[];
  private readonly stackCache = new Map<string, ResolvedToken | null>();

  constructor(theme: ThemeDefinition) {
    const compiled: CompiledSelector[] = [];
    let order = 0;
    for (const rule of theme.tokenColors ?? []) {
      const fg = rule.settings?.foreground;
      if (!fg) {
        continue;
      }
      const normFg = normalizeHex(fg);
      const italic = isItalicStyle(rule.settings?.fontStyle);
      const rawScopes = Array.isArray(rule.scope)
        ? rule.scope
        : typeof rule.scope === 'string'
          ? rule.scope.split(',')
          : [];
      for (const raw of rawScopes) {
        const trimmed = raw.trim();
        if (!trimmed) {
          continue;
        }
        const parts = trimmed.split(/\s+/).filter(Boolean);
        if (parts.length > 0) {
          compiled.push({ parts, foreground: normFg, italic, ruleOrder: order++ });
        }
      }
    }
    this.selectors = compiled;

    const sem: CompiledSemanticRule[] = [];
    for (const [key, entry] of Object.entries(theme.semanticTokenColors ?? {})) {
      const fg = typeof entry === 'string' ? entry : entry?.foreground;
      const italic = typeof entry === 'string' ? false : isItalicStyle(entry?.fontStyle);
      if (!fg) {
        continue;
      }
      const [selector, language] = key.split(':');
      const [tokenType, ...modifiers] = selector.split('.');
      if (tokenType) {
        sem.push({ tokenType, modifiers, language: language || undefined, foreground: normalizeHex(fg), italic });
      }
    }
    this.semanticRules = sem;
  }

  /**
   * Resolves a TextMate scope stack to the Blade Runner foreground hex color,
   * using TextMate specificity (deepest stack index > longest leaf prefix >
   * total selector length > later rule order).
   */
  resolveTextMateToken(scopes: readonly string[]): ResolvedToken | null {
    if (scopes.length === 0) {
      return null;
    }
    const cacheKey = scopes.join('\0');
    const cached = this.stackCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    let bestDepth = -1;
    let bestLeafLen = -1;
    let bestTotalLen = -1;
    let bestOrder = -1;
    let best: ResolvedToken | null = null;

    for (const sel of this.selectors) {
      const m = matchDescendantSelector(scopes, sel.parts);
      if (!m) {
        continue;
      }
      const better =
        m.depth > bestDepth ||
        (m.depth === bestDepth && m.leafLen > bestLeafLen) ||
        (m.depth === bestDepth && m.leafLen === bestLeafLen && m.totalLen > bestTotalLen) ||
        (m.depth === bestDepth && m.leafLen === bestLeafLen && m.totalLen === bestTotalLen && sel.ruleOrder > bestOrder);
      if (better) {
        bestDepth = m.depth;
        bestLeafLen = m.leafLen;
        bestTotalLen = m.totalLen;
        bestOrder = sel.ruleOrder;
        best = { color: sel.foreground, italic: sel.italic };
      }
    }

    if (this.stackCache.size > 8192) {
      this.stackCache.clear();
    }
    this.stackCache.set(cacheKey, best);
    return best;
  }

  resolveTextMateColor(scopes: readonly string[]): string | null {
    return this.resolveTextMateToken(scopes)?.color ?? null;
  }

  /**
   * Resolves a TextMate scope stack directly to a glowing Blade Runner token,
   * or null if the resolved color is sharp (non-glowing).
   */
  resolveTextMateGlowToken(scopes: readonly string[]): ResolvedToken | null {
    const tok = this.resolveTextMateToken(scopes);
    return tok && lookupGlowTier(tok.color, tok.italic) ? tok : null;
  }

  /**
   * Resolves a TextMate scope stack directly to a glowing Blade Runner hex
   * color, or null if the resolved color is crisp (non-glowing).
   */
  resolveTextMateGlowColor(scopes: readonly string[]): string | null {
    return this.resolveTextMateGlowToken(scopes)?.color ?? null;
  }

  /**
   * Resolves an LSP semantic token (type + modifiers) to its Blade Runner hex
   * color (including crisp colors like #E8EEF5 or #AEE6FC so semantic tokens
   * can cleanly override a mis-scoped TextMate token back to crisp!).
   */
  resolveSemanticToken(tokenType: string, modifiers: readonly string[], languageId?: string): ResolvedToken | null {
    let bestScore = -1;
    let best: ResolvedToken | null = null;
    for (const rule of this.semanticRules) {
      if (rule.language && rule.language !== languageId) {
        continue;
      }
      if (rule.tokenType !== '*' && rule.tokenType !== tokenType) {
        continue;
      }
      if (rule.modifiers.length > 0 && !rule.modifiers.every((m) => modifiers.includes(m))) {
        continue;
      }
      const score =
        (rule.tokenType === '*' ? 0 : 100) +
        rule.modifiers.length * 10 +
        (rule.language ? 5 : 0);
      if (score >= bestScore) {
        bestScore = score;
        best = { color: rule.foreground, italic: rule.italic };
      }
    }
    return best;
  }

  resolveSemanticColor(tokenType: string, modifiers: readonly string[], languageId?: string): string | null {
    return this.resolveSemanticToken(tokenType, modifiers, languageId)?.color ?? null;
  }

  resolveSemanticGlowColor(tokenType: string, modifiers: readonly string[], languageId?: string): string | null {
    const color = this.resolveSemanticColor(tokenType, modifiers, languageId);
    return color && lookupGlowTier(color) ? color : null;
  }
}
