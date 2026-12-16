import { desktopSettingsAvailable } from '../lib/desktop';
import { SettingRow } from './setting-row';

export function KeyboardSettings() {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = mac ? '⌘' : 'Ctrl';
  const desktop = desktopSettingsAvailable();
  const alt = mac ? '⌥' : 'Alt';
  const shortcuts: [string, string[]][] = [
    ['New agent', desktop ? [mod, 'N'] : [mod, alt, 'N']],
    ['Search everything', [mod, 'K']],
    ...(desktop
      ? ([
          ['Search in chat', [mod, 'F']],
          ['Focus the message box', [mod, 'L']],
          ['Go back', [alt, '←']],
          ['Go forward', [alt, '→']],
        ] as [string, string[]][])
      : ([['Focus the message box', ['/']]] as [string, string[]][])),
    ['Show or hide the sidebar', [mod, 'B']],
    ['Open settings', [mod, ',']],
    ['Stop all agents', [mod, mac ? '⇧' : 'Shift', '.']],
  ];
  return (
    <div className="account-region">
      {shortcuts.map(([title, keys]) => (
        <SettingRow key={title} title={title}>
          <span className="settings-keys">
            {keys.map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}
          </span>
        </SettingRow>
      ))}
    </div>
  );
}
