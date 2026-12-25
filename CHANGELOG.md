# Changelog

## 1.0.7

- Recalibrated all 5 selective **Halo** tiers on GPU Skia against `meslo-glow v0.2.1` under ITU-R BT.2124 ($\Delta E_{ITP}$), NVIDIA LDR-FLIP, IDMS linear luminous flux, and APCA-W3.
- Fixed sRGB Display P3 clipping via gamut-gated CSS `if()` while preserving `engines.vscode: ^1.85.0` and **Theme Lock**.
- Tuned the `#141A28` **Surface Moat** to keep inner letter counters sharp without dark bruising over selection and diff highlights.
- Added Obsidian link to the README.

## 1.0.6

- Restored crisp single-radius glow stops with 4× sharpening moats (eliminating the dual-radius fog introduced in `1.0.5`) and added permanent halo-energy and APCA readability invariant tests.
- Switched Find match highlights back to native editor defaults for predictable readability.
- Updated editor and terminal cursors to off-white (`#E8EEF5`) and the active gutter line number to string cream (`#FCEEA8`).
- Added muted neutral dimming (`#606870`) with glow suppression for unused and deprecated code diagnostics.

## 1.0.5

- Calibrated multi-tier selective neon glow down one step across all 5 tiers for sharper readability in dense code and JSON files.
- Replaced amber search match highlights with Ultraviolet (`#7C4DFF4D`) for matches and Electric Magenta (`#FF209088`) for the active match.

## 1.0.4

- Cut VSIX package size by 70% (~310 KB → ~93 KB) across both Visual Studio Marketplace and Open VSX by removing the bundled `onig.wasm`, optimizing `icon.png` while preserving Display P3, and tightening VSIX compression.
- Accelerated syntax glow tokenization, scrolling, and typing with binary `tokenizeLine2` span caching, incremental edit convergence, viewport-scoped semantic token decoding, two-pointer semantic subtraction, split-editor-safe timers, and active-bucket decoration updates.
- Updated the ANSI 0–15 terminal palette with warmer yellow (`#FFD088`), crisper cyan (`#1DB6BD`), and refreshed bright accents.

## 1.0.3

- Replaced Cursor and Windsurf references with Grok Build and Devin, and removed the Glass Agents note.
- Updated the Aylin attribution link per registry (Visual Studio Marketplace vs. GitHub).

## 1.0.2

- Removed the separate theme `id` so the Color Theme picker displays a clean **Blade Runner** entry without trailing slug text.

## 1.0.1

- Updated extension icon to enlarged crimson framing with wet-street neon reflection.
- Refined Marketplace overview copy and removed the redundant glow tier column from the syntax palette table.

## 1.0.0

- Initial release.
- Dark UI theme, multi-language syntax highlighting, terminal ANSI palette, and 6-color rainbow brackets.
- 5-tier selective neon glow using TextMate and LSP semantic tokens with wide-color Display P3 primaries.
