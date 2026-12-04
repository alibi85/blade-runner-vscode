import * as vscode from 'vscode';
import { BladeRunnerGlowController } from './glowController.ts';

const GLOW_ENABLED_STATE_KEY = 'bladeRunner.glowEnabled';

let controller: BladeRunnerGlowController | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const initialEnabled = context.globalState.get<boolean>(GLOW_ENABLED_STATE_KEY, true);
  controller = new BladeRunnerGlowController(context.extensionPath, initialEnabled);
  context.subscriptions.push(controller);

  const toggleCmd = vscode.commands.registerCommand('bladeRunner.toggleGlow', async () => {
    if (!controller) {
      return;
    }
    const next = !controller.isGlowEnabled();
    await context.globalState.update(GLOW_ENABLED_STATE_KEY, next);
    controller.setGlowEnabled(next);
    const state = next ? 'enabled' : 'disabled';
    void vscode.window.setStatusBarMessage(`Blade Runner Neon Glow ${state}`, 2500);
  });

  context.subscriptions.push(toggleCmd);
}

export function deactivate(): void {
  controller?.dispose();
  controller = undefined;
}
