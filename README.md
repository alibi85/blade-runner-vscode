<p align="center">
  <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/hero.png" alt="Blade Runner selective neon glow preview" width="800"/>
</p>

A neon-noir theme with multi-tier selective syntactic glow inspired by *Blade Runner* (1982).

- **No workbench patching** — Native glow via TextMate and LSP semantic tokens that works out of the box and survives editor updates.
- **Display P3 & rainbow brackets** — Wide-gamut Display P3 neon on macOS and built-in 6-color rainbow brackets.
- **Any language** — Tokenizes only the visible viewport using your editor's installed grammars.
- **Theme-locked** — Glow automatically turns off when switching to another theme or previewing themes in the picker.

&nbsp;

## Neon Glow

<p align="center">
  <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/glow-compare.png" alt="Glow off vs Glow on comparison" width="800"/>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/tier-strip.png" alt="5-tier glow scale: Widest, Strong, Balanced, Subtle, Shimmer" width="800"/>
</p>

Functions, keywords, types, numbers, constants, operators, and brackets radiate with an optical halo and obsidian moat. Variables, properties, strings, and comments remain sharply delineated for maximum readability.

Toggle glow anytime from the Command Palette with **`Blade Runner: Toggle Neon Glow`**.

&nbsp;

## Get Started

1. Open **Extensions** (`Cmd+Shift+X` / `Ctrl+Shift+X`) in **VS Code**, **Cursor**, or **Windsurf**.
2. Search for **Blade Runner Glow** and click **Install**.
3. Open **Color Theme** (`Cmd+K Cmd+T` / `Ctrl+K Ctrl+T`) and select **Blade Runner**.

&nbsp;

## Syntax Palette

| Scope | No glow / Glow | Hex | Glow tier |
| --- | :---: | --- | --- |
| Background | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/background.png" alt="Background #141A28" width="198" height="32"/> | `#141A28` | — |
| Function / Method | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/function.png" alt="render() no glow vs glow" width="198" height="32"/> | `#72E7CC` | Widest |
| Keyword | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/keyword.png" alt="return no glow vs glow" width="198" height="32"/> | `#FF83A8` | Strong |
| Built-in Type | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/builtin.png" alt="string no glow vs glow" width="198" height="32"/> | `#FF876D` | Strong |
| Number | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/number.png" alt="2019 no glow vs glow" width="198" height="32"/> | `#FF5266` | Strong |
| Type / Interface | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/type.png" alt="Tyrell no glow vs glow" width="198" height="32"/> | `#FFD088` | Balanced |
| Attribute / Built-in | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/attribute.png" alt="@inline no glow vs glow" width="198" height="32"/> | `#FEF998` | Subtle / Strong |
| Operator / Bracket | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/operator.png" alt=":= { } no glow vs glow" width="198" height="32"/> | `#55A2FF` | Shimmer |
| String | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/string.png" alt="SELECT string" width="198" height="32"/> | `#FCEEA8` | — |
| Property / Field | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/property.png" alt=".nexus" width="198" height="32"/> | `#AEE6FC` | — |
| Foreground / Var | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/foreground.png" alt="deckard" width="198" height="32"/> | `#E8EEF5` | — |
| Comment | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/comment.png" alt="// note" width="198" height="32"/> | `#606870` | — |
| Link Text | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/link-text.png" alt="[docs]" width="198" height="32"/> | `#FF6090` | — |
| Link URI | <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/palette/link-uri.png" alt="tyrell.io no glow vs glow" width="198" height="32"/> | `#20C8B0` | Widest |

&nbsp;

## Compatibility & Notes

- **Editors:** VS Code **1.85+** (Visual Studio Marketplace), **Cursor**, **Windsurf**, and compatible editors (Open VSX Registry).
- **GPU renderer:** VS Code's `editor.experimentalGpuAcceleration` ignores CSS `text-shadow` (colors still apply).
- **Cursor:** Applies in the IDE / Editor window, not the Glass Agents window.

&nbsp;

## Also Available For

[Neovim](https://github.com/alibi85/blade-runner.nvim) &#x2B29; [Zed](https://github.com/alibi85/blade-runner-zed) &#x2B29; [JetBrains](https://github.com/alibi85/blade-runner-jetbrains)

&nbsp;

<p align="center">
  <img src="https://raw.githubusercontent.com/alibi85/blade-runner-vscode/main/assets/footer.png" alt="Blade Runner" width="800" height="68"/>
</p>

<p align="center">
  <sub><a href="https://github.com/alibi85/blade-runner-vscode/blob/main/LICENSE">MIT License</a> &copy; 2026 Jonah Purinton &#x2B29; Based on the <a href="https://github.com/AhmedAbdulrahman/aylin-vscode-theme">Aylin</a> theme.</sub>
</p>
