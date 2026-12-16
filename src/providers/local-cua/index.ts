import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { DesktopControl, DesktopRequest } from '../../ports/desktop.ts';

const execFileAsync = promisify(execFile);

function powershell(script: string, signal?: AbortSignal) {
  return execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script],
    { signal, timeout: 25_000, maxBuffer: 16 * 1024 * 1024 },
  );
}

const windowsAppsScript = `
Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } |
  Select-Object @{Name='pid';Expression={$_.Id}}, @{Name='name';Expression={$_.ProcessName}}, @{Name='title';Expression={$_.MainWindowTitle}} |
  ConvertTo-Json -Compress
`;

const windowsScreenshotScript = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
[Convert]::ToBase64String($ms.ToArray())
`;

function windowsClickScript(x: number, y: number, button: string) {
  const down = button === 'right' ? '0x0008' : '0x0002';
  const up = button === 'right' ? '0x0010' : '0x0004';
  return `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class MatesMouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
}
"@
[MatesMouse]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null
[MatesMouse]::mouse_event(${down}, 0, 0, 0, [UIntPtr]::Zero)
[MatesMouse]::mouse_event(${up}, 0, 0, 0, [UIntPtr]::Zero)
`;
}

function windowsTypeScript(text: string) {
  const escaped = text.replace(/([+^%~(){}[\]])/g, '{$1}').replace(/'/g, "''");
  return `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait('${escaped}')
`;
}

export function createLocalCuaDriver(options?: { agentDesktopBinary?: string }): DesktopControl {
  const binary = options?.agentDesktopBinary;

  async function tryAgentDesktop(input: DesktopRequest, signal?: AbortSignal) {
    if (!binary) return null;
    const { stdout } = await execFileAsync(binary, ['--json', JSON.stringify(input)], {
      signal,
      timeout: 30_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    return JSON.parse(stdout) as Record<string, unknown>;
  }

  return {
    async request(input, signal) {
      const delegated = await tryAgentDesktop(input, signal);
      if (delegated) return delegated;

      if (process.platform !== 'win32') {
        throw new Error(
          `Local background CUA driver requires agent-desktop binary on ${process.platform}.`,
        );
      }

      if (input.op === 'apps') {
        const { stdout } = await powershell(windowsAppsScript, signal);
        const trimmed = stdout.trim();
        if (!trimmed) return { apps: [] };
        const parsed = JSON.parse(trimmed);
        return { apps: Array.isArray(parsed) ? parsed : [parsed] };
      }

      if (input.op === 'screenshot') {
        const { stdout } = await powershell(windowsScreenshotScript, signal);
        return { mimeType: 'image/png', dataBase64: stdout.trim() };
      }

      if (input.op === 'click') {
        const x = Number(input.x);
        const y = Number(input.y);
        if (!Number.isFinite(x) || !Number.isFinite(y))
          throw new Error('click requires numeric x and y coordinates.');
        const button = typeof input.button === 'string' ? input.button : 'left';
        await powershell(windowsClickScript(x, y, button), signal);
        return { ok: true, x, y, button };
      }

      if (input.op === 'type' || input.op === 'key') {
        const text = String(input.text ?? input.keys ?? '');
        if (!text) throw new Error(`${input.op} requires text or keys.`);
        await powershell(windowsTypeScript(text), signal);
        return { ok: true };
      }

      if (input.op === 'cancel') return { cancelled: true };

      throw new Error(`Unsupported local CUA op: ${input.op}`);
    },
  };
}
