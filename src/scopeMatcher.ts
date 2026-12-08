import { lookupGlowBucketIndex, lookupGlowTier, normalizeHex } from './palette.ts';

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

export interface SemanticLegendLike {
  readonly tokenTypes: readonly string[];
  readonly tokenModifiers: readonly string[];
}

/** Returned by compiled semantic lookup when no semantic rule matches the token. */
export const SEMANTIC_NO_MATCH = -2;
/** Returned by compiled semantic lookup when a crisp (non-glowing) rule matches. */
export const SEMANTIC_CRISP = -1;

export type CompiledSemanticLookup = (tokenTypeIdx: number, modifierBits: number) => number;

interface CompiledSelector {
  readonly leaf: string;
  readonly parts: readonly string[];
  readonly leafLen: number;
  readonly totalLen: number;
  readonly token: ResolvedToken;
  readonly ruleOrder: number;
}

interface CompiledSemanticRule {
  readonly tokenType: string;
  readonly modifiers: readonly string[];
  readonly language?: string;
  readonly token: ResolvedToken;
  readonly bucket: number;
  readonly score: number;
  readonly order: number;
}

interface BoundSemanticRule {
  readonly reqMask: number;
  readonly bucket: number;
}

function isItalicStyle(fontStyle: string | undefined): boolean {
  return typeof fontStyle === 'string' && /\bitalic\b/i.test(fontStyle);
}

function scopeRoot(scope: string): string {
  const dot = scope.indexOf('.');
  return dot === -1 ? scope : scope.slice(0, dot);
}

function scopeMatchesPrefix(scope: string, selector: string): boolean {
  if (scope === selector) {
    return true;
  }
  return scope.length > selector.length && scope.startsWith(selector) && scope.charCodeAt(selector.length) === 46; // '.'
}

function matchAncestors(scopes: readonly string[], leafIndex: number, parts: readonly string[]): boolean {
  let partIdx = parts.length - 2;
  for (let j = leafIndex - 1; j >= 0 && partIdx >= 0; j--) {
    if (scopeMatchesPrefix(scopes[j], parts[partIdx])) {
      partIdx--;
    }
  }
  return partIdx < 0;
}

export class BladeRunnerScopeMatcher {
  private readonly tokenColors: readonly ThemeTokenRule[];
  private selectorsByRoot: Map<string, CompiledSelector[]> | null = null;
  private readonly semanticByType = new Map<string, CompiledSemanticRule[]>();
  private readonly wildcardSemantic: CompiledSemanticRule[] = [];
  private readonly stackCache = new Map<string, ResolvedToken | null>();

  constructor(theme: ThemeDefinition) {
    this.tokenColors = theme.tokenColors ?? [];

    let semOrder = 0;
    for (const [key, entry] of Object.entries(theme.semanticTokenColors ?? {})) {
      const fg = typeof entry === 'string' ? entry : entry?.foreground;
      const italic = typeof entry === 'string' ? false : isItalicStyle(entry?.fontStyle);
      if (!fg) {
        continue;
      }
      const [selector, language] = key.split(':');
      const [tokenType, ...modifiers] = selector.split('.');
      if (!tokenType) {
        continue;
      }
      const color = normalizeHex(fg);
      const bucket = lookupGlowBucketIndex(color, italic);
      const score =
        (tokenType === '*' ? 0 : 100) +
        modifiers.length * 10 +
        (language ? 5 : 0);
      const compiledRule: CompiledSemanticRule = {
        tokenType,
        modifiers,
        language: language || undefined,
        token: { color, italic },
        bucket,
        score,
        order: semOrder++,
      };
      if (tokenType === '*') {
        this.wildcardSemantic.push(compiledRule);
      } else {
        let list = this.semanticByType.get(tokenType);
        if (!list) {
          list = [];
          this.semanticByType.set(tokenType, list);
        }
        list.push(compiledRule);
      }
    }
  }

  /**
   * Resolves a TextMate scope stack to the Blade Runner foreground hex color,
   * using TextMate specificity (deepest stack index > longest leaf prefix >
   * total selector length > later rule order).
   */
  private ensureSelectorsCompiled(): Map<string, CompiledSelector[]> {
    if (this.selectorsByRoot) {
      return this.selectorsByRoot;
    }
    const byRoot = new Map<string, CompiledSelector[]>();
    let order = 0;
    for (const rule of this.tokenColors) {
      const fg = rule.settings?.foreground;
      if (!fg) {
        continue;
      }
      const token: ResolvedToken = {
        color: normalizeHex(fg),
        italic: isItalicStyle(rule.settings?.fontStyle),
      };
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
        if (parts.length === 0) {
          continue;
        }
        const leaf = parts[parts.length - 1];
        let totalLen = 0;
        for (let i = 0; i < parts.length; i++) {
          totalLen += parts[i].length;
        }
        const sel: CompiledSelector = {
          leaf,
          parts,
          leafLen: leaf.length,
          totalLen,
          token,
          ruleOrder: order++,
        };
        const root = scopeRoot(leaf);
        let list = byRoot.get(root);
        if (!list) {
          list = [];
          byRoot.set(root, list);
        }
        list.push(sel);
      }
    }
    this.selectorsByRoot = byRoot;
    return byRoot;
  }

  resolveTextMateToken(scopes: readonly string[]): ResolvedToken | null {
    const len = scopes.length;
    if (len === 0) {
      return null;
    }
    const cacheKey = len === 1 ? scopes[0] : scopes.join('\0');
    const cached = this.stackCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    const selectorsByRoot = this.ensureSelectorsCompiled();
    let best: ResolvedToken | null = null;

    // Walk from deepest scope outward: any match at depth `i` strictly beats
    // every match at shallower depths `< i`, so we stop at the first depth that matches.
    for (let i = len - 1; i >= 0; i--) {
      const scope = scopes[i];
      const candidates = selectorsByRoot.get(scopeRoot(scope));
      if (!candidates) {
        continue;
      }
      let bestLeafLen = -1;
      let bestTotalLen = -1;
      let bestOrder = -1;
      for (let c = 0; c < candidates.length; c++) {
        const sel = candidates[c];
        if (!scopeMatchesPrefix(scope, sel.leaf)) {
          continue;
        }
        if (sel.parts.length > 1 && !matchAncestors(scopes, i, sel.parts)) {
          continue;
        }
        if (
          sel.leafLen > bestLeafLen ||
          (sel.leafLen === bestLeafLen && sel.totalLen > bestTotalLen) ||
          (sel.leafLen === bestLeafLen && sel.totalLen === bestTotalLen && sel.ruleOrder > bestOrder)
        ) {
          bestLeafLen = sel.leafLen;
          bestTotalLen = sel.totalLen;
          bestOrder = sel.ruleOrder;
          best = sel.token;
        }
      }
      if (best !== null) {
        break;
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
    let bestOrder = -1;
    let best: ResolvedToken | null = null;

    const scan = (rules: readonly CompiledSemanticRule[] | undefined): void => {
      if (!rules) {
        return;
      }
      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        if (rule.language && rule.language !== languageId) {
          continue;
        }
        if (rule.score < bestScore || (rule.score === bestScore && rule.order < bestOrder)) {
          continue;
        }
        const reqMods = rule.modifiers;
        if (reqMods.length > 0) {
          if (modifiers.length < reqMods.length) {
            continue;
          }
          let allMatch = true;
          for (let m = 0; m < reqMods.length; m++) {
            if (!modifiers.includes(reqMods[m])) {
              allMatch = false;
              break;
            }
          }
          if (!allMatch) {
            continue;
          }
        }
        bestScore = rule.score;
        bestOrder = rule.order;
        best = rule.token;
      }
    };

    scan(this.semanticByType.get(tokenType));
    scan(this.wildcardSemantic);
    return best;
  }

  /**
   * Compiles an O(1) bitmask + memoized resolver bound to an LSP
   * SemanticTokensLegend and languageId, eliminating per-token modifier string
   * array allocations and rule scans.
   */
  compileSemanticLookup(legend: SemanticLegendLike, languageId: string): CompiledSemanticLookup {
    const typeCount = legend.tokenTypes.length;
    const modBitByName = new Map<string, number>();
    for (let bit = 0; bit < legend.tokenModifiers.length && bit < 32; bit++) {
      modBitByName.set(legend.tokenModifiers[bit], 1 << bit);
    }

    const zeroModBucket = new Int8Array(typeCount);
    zeroModBucket.fill(SEMANTIC_NO_MATCH);
    const rulesByTypeIdx: Array<BoundSemanticRule[] | null> = new Array(typeCount).fill(null);
    const modCacheByTypeIdx: Array<Map<number, number> | null> = new Array(typeCount).fill(null);

    for (let typeIdx = 0; typeIdx < typeCount; typeIdx++) {
      const tokenType = legend.tokenTypes[typeIdx];
      const exact = this.semanticByType.get(tokenType);
      const combined: CompiledSemanticRule[] = [];
      if (exact) {
        for (let i = 0; i < exact.length; i++) {
          if (!exact[i].language || exact[i].language === languageId) {
            combined.push(exact[i]);
          }
        }
      }
      for (let i = 0; i < this.wildcardSemantic.length; i++) {
        const w = this.wildcardSemantic[i];
        if (!w.language || w.language === languageId) {
          combined.push(w);
        }
      }
      if (combined.length === 0) {
        continue;
      }
      // Highest score wins; on equal score, later theme rule wins.
      combined.sort((a, b) => b.score - a.score || b.order - a.order);

      const bound: BoundSemanticRule[] = [];
      for (let i = 0; i < combined.length; i++) {
        const rule = combined[i];
        let reqMask = 0;
        let possible = true;
        for (let m = 0; m < rule.modifiers.length; m++) {
          const bit = modBitByName.get(rule.modifiers[m]);
          if (bit === undefined) {
            possible = false;
            break;
          }
          reqMask |= bit;
        }
        if (!possible) {
          continue;
        }
        bound.push({ reqMask, bucket: rule.bucket });
        if (reqMask === 0 && zeroModBucket[typeIdx] === SEMANTIC_NO_MATCH) {
          zeroModBucket[typeIdx] = rule.bucket;
        }
      }
      if (bound.length > 0) {
        rulesByTypeIdx[typeIdx] = bound;
      }
    }

    return (tokenTypeIdx: number, modifierBits: number): number => {
      if (tokenTypeIdx < 0 || tokenTypeIdx >= typeCount) {
        return SEMANTIC_NO_MATCH;
      }
      if (modifierBits === 0) {
        return zeroModBucket[tokenTypeIdx];
      }
      const rules = rulesByTypeIdx[tokenTypeIdx];
      if (!rules) {
        return SEMANTIC_NO_MATCH;
      }
      let cache = modCacheByTypeIdx[tokenTypeIdx];
      if (cache) {
        const hit = cache.get(modifierBits);
        if (hit !== undefined) {
          return hit;
        }
      } else {
        cache = new Map<number, number>();
        modCacheByTypeIdx[tokenTypeIdx] = cache;
      }
      let resolved = SEMANTIC_NO_MATCH;
      for (let i = 0; i < rules.length; i++) {
        const req = rules[i].reqMask;
        if ((modifierBits & req) === req) {
          resolved = rules[i].bucket;
          break;
        }
      }
      cache.set(modifierBits, resolved);
      return resolved;
    };
  }

  resolveSemanticColor(tokenType: string, modifiers: readonly string[], languageId?: string): string | null {
    return this.resolveSemanticToken(tokenType, modifiers, languageId)?.color ?? null;
  }

  resolveSemanticGlowColor(tokenType: string, modifiers: readonly string[], languageId?: string): string | null {
    const color = this.resolveSemanticColor(tokenType, modifiers, languageId);
    return color && lookupGlowTier(color) ? color : null;
  }
}
