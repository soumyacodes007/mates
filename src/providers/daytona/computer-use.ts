import type { DesktopControl, DesktopRequest } from '../../ports/desktop.ts';
import type { SandboxInstance } from '../../ports/sandbox.ts';

export function createSandboxDesktopControl(
  resolveSandbox: () => Promise<SandboxInstance>,
): DesktopControl {
  return {
    async request(input: DesktopRequest) {
      const sandbox = await resolveSandbox();
      const cua = sandbox.computerUse;
      if (!cua) throw new Error(`Sandbox ${sandbox.id} does not expose computerUse.`);

      if (input.op === 'start') {
        await cua.start();
        return await cua.status();
      }

      if (input.op === 'stop') {
        await cua.stop();
        return { active: false };
      }

      if (input.op === 'status') {
        return await cua.status();
      }

      if (input.op === 'apps') {
        const windows = await cua.listWindows();
        return { apps: windows };
      }

      if (input.op === 'screenshot') {
        const image = await cua.screenshot();
        return { mimeType: 'image/png', dataBase64: image.toString('base64') };
      }

      if (input.op === 'click' || input.op === 'press') {
        const x = Number(input.x);
        const y = Number(input.y);
        if (!Number.isFinite(x) || !Number.isFinite(y))
          throw new Error(`${input.op} requires numeric x and y coordinates.`);
        const button =
          input.button === 'right' || input.button === 'middle' ? input.button : 'left';
        await cua.click(x, y, button);
        return { ok: true, x, y, button };
      }

      if (input.op === 'double_click') {
        const x = Number(input.x);
        const y = Number(input.y);
        await cua.doubleClick(x, y);
        return { ok: true, x, y };
      }

      if (input.op === 'move') {
        const x = Number(input.x);
        const y = Number(input.y);
        await cua.move(x, y);
        return { ok: true, x, y };
      }

      if (input.op === 'drag') {
        await cua.drag(
          Number(input.fromX),
          Number(input.fromY),
          Number(input.toX),
          Number(input.toY),
        );
        return { ok: true };
      }

      if (input.op === 'scroll') {
        const direction = input.direction === 'up' ? 'up' : 'down';
        await cua.scroll(
          Number(input.x ?? 0),
          Number(input.y ?? 0),
          direction,
          typeof input.amount === 'number' ? input.amount : undefined,
        );
        return { ok: true };
      }

      if (input.op === 'type') {
        const text = String(input.text ?? '');
        await cua.type(text);
        return { ok: true };
      }

      if (input.op === 'key') {
        const keys = String(input.keys ?? '');
        const parts = keys
          .split('+')
          .map((part) => part.trim())
          .filter(Boolean);
        const key = parts.pop() ?? '';
        await cua.press(key, parts.length ? parts : undefined);
        return { ok: true };
      }

      if (input.op === 'cancel') return { cancelled: true };

      throw new Error(`Unsupported cloud computerUse op: ${input.op}`);
    },
  };
}
