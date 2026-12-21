import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { usePageData } from '../hooks/use-page-data';
import { errorMessage } from '../lib/api';
import {
  checkDesktopUpdates,
  desktopRuntimeAvailable,
  desktopUpdateStatus,
  restartDesktopApp,
  restartDesktopUpdate,
  subscribeDesktopUpdateStatus,
  type DesktopBehavior,
  type DesktopUpdateStatus,
} from '../lib/desktop';
import {
  saveDevicePreference,
  useDevicePreference,
  type DevicePreference,
  type DevicePreferenceValue,
} from '../lib/device-preferences';
import { navigate } from '../lib/navigation';
import {
  saveSendShortcut,
  sendShortcut,
  subscribeSendShortcut,
  type SendShortcut,
} from '../lib/send-shortcut';
import type { useDesktopSettings } from './desktop-settings';
import { SettingRow } from './setting-row';
import { Button, Notice, Switch } from './ui';

type NativeSettings = ReturnType<typeof useDesktopSettings>;

type ChannelsData = { channels: { provider: string; status: string }[] };
const channelProviders = [
  { id: 'telegram', name: 'Telegram', hint: 'Message Mates in a private chat with your bot.' },
  { id: 'whatsapp', name: 'WhatsApp', hint: 'Chat with Mates in WhatsApp.' },
];

export function ChannelSettings() {
  const { data } = usePageData<ChannelsData>('/api/channels');
  return (
    <div className="account-region">
      {channelProviders.map((provider) => {
        const configured = data?.channels.some(
          (item) => item.provider === provider.id && item.status === 'configured',
        );
        return (
          <SettingRow
            key={provider.id}
            className="settings-channel-row"
            title={
              <span className="settings-channel-name">
                <img src={`/logos/${provider.id}.svg`} alt="" width={22} height={22} />
                {provider.name}
              </span>
            }
            hint={provider.hint}
          >
            <span className="settings-channel-action">
              <span className="setting-row-value">{configured ? 'Connected' : 'Needs setup'}</span>
              <Button
                size="sm"
                variant="secondary"
                className="settings-accent-button"
                onClick={() => navigate('/channels')}
              >
                {configured ? 'Manage' : 'Set up'}
              </Button>
            </span>
          </SettingRow>
        );
      })}
    </div>
  );
}

function Choices<Value extends string>({
  labelledBy,
  value,
  options,
  onChoose,
  disabled,
}: {
  labelledBy: string;
  value: Value | undefined;
  options: [Value, string][];
  onChoose(value: Value): void;
  disabled?: boolean;
}) {
  return (
    <div className="settings-segmented" role="group" aria-labelledby={labelledBy}>
      {options.map(([option, label]) => (
        <Button
          key={option}
          type="button"
          size="sm"
          variant="ghost"
          aria-pressed={value === option}
          disabled={disabled}
          onClick={() => onChoose(option)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

export function ChatPreferences({ native }: { native: NativeSettings }) {
  const id = useId();
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const shortcut = useSyncExternalStore(
    subscribeSendShortcut,
    sendShortcut,
    (): SendShortcut => 'enter',
  );
  const sort = useDevicePreference('chatSort');
  const steps = useDevicePreference('agentSteps');
  const actions = useDevicePreference('messageActions');
  const [error, setError] = useState('');
  function keep(change: () => void) {
    setError('');
    try {
      change();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }
  function choose<Name extends DevicePreference>(name: Name, value: DevicePreferenceValue<Name>) {
    keep(() => saveDevicePreference(name, value));
  }
  return (
    <>
      <div className="account-region">
        <SettingRow
          title="Send shortcut"
          titleId={`${id}-send`}
          hint="Choose the keys that send a message on this device and browser. The other choice adds a new line."
        >
          <Choices<SendShortcut>
            labelledBy={`${id}-send`}
            value={shortcut}
            options={[
              ['enter', 'Enter'],
              ['modifier', mac ? '⌘ Enter' : 'Ctrl+Enter'],
            ]}
            onChoose={(value) => keep(() => saveSendShortcut(value))}
          />
        </SettingRow>
        <SettingRow
          title="Sort chats"
          titleId={`${id}-sort`}
          hint="Choose how the sidebar sorts agents on this device and browser. Channels stay at the top."
        >
          <Choices
            labelledBy={`${id}-sort`}
            value={sort}
            options={[
              ['default', 'Fixed order'],
              ['recent', 'Recent activity'],
            ]}
            onChoose={(value) => choose('chatSort', value)}
          />
        </SettingRow>
        <SettingRow
          title="Show agent steps"
          hint="Open the thinking and tool steps under each reply by default on this device and browser."
        >
          <Switch
            checked={steps === 'open'}
            aria-label="Show agent steps"
            onCheckedChange={(open) => choose('agentSteps', open ? 'open' : 'closed')}
          />
        </SettingRow>
        <SettingRow
          title="Compact message actions"
          hint="Show React, Reply and More beside a message, and its time, when you point at it. When this is off, every action and the time show under each message."
        >
          <Switch
            checked={actions === 'compact'}
            aria-label="Compact message actions"
            onCheckedChange={(compact) => choose('messageActions', compact ? 'compact' : 'full')}
          />
        </SettingRow>
        {desktopRuntimeAvailable() && supports(native, 'openLinksInMates') && (
          <SettingRow
            title="Open external links in"
            titleId={`${id}-links`}
            hint="With Mates, links in your chats open in a Mates window. Sign-in and billing pages, and other links, open in the default browser."
          >
            <Choices
              labelledBy={`${id}-links`}
              value={native.settings?.openLinksInMates ? 'mates' : 'browser'}
              disabled={native.busy}
              options={[
                ['browser', 'Default browser'],
                ['mates', 'Mates'],
              ]}
              onChoose={(value) =>
                void native.save({ openLinksInMates: value === 'mates' }).catch(() => {})
              }
            />
          </SettingRow>
        )}
      </div>
      {error && <Notice>{error}</Notice>}
    </>
  );
}

function BehaviorSwitch({
  native,
  field,
  label,
  disabled,
}: {
  native: NativeSettings;
  field: keyof DesktopBehavior;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Switch
      checked={native.settings?.[field] === true}
      disabled={disabled || native.busy || !native.settings}
      aria-label={label}
      onCheckedChange={(value) => void native.save({ [field]: value }).catch(() => {})}
    />
  );
}

function supports(native: NativeSettings, field: keyof DesktopBehavior) {
  return typeof native.settings?.[field] === 'boolean';
}

export function AppBehaviorSettings({ native }: { native: NativeSettings }) {
  const local = desktopRuntimeAvailable();
  if (!native.settings) return null;
  return (
    <div className="account-region">
      <SettingRow
        title="Launch Mates at login"
        hint="Open the app when you sign in to this computer."
      >
        <Switch
          checked={native.settings.launchAtLogin}
          disabled={native.busy}
          aria-label="Launch Mates at login"
          onCheckedChange={(launchAtLogin) => void native.save({ launchAtLogin }).catch(() => {})}
        />
      </SettingRow>
      {supports(native, 'restoreWorkspace') && (
        <SettingRow
          title="Restore the last workspace on launch"
          hint="Reopen the page and window position from when you last quit Mates."
        >
          <BehaviorSwitch native={native} field="restoreWorkspace" label="Restore workspace" />
        </SettingRow>
      )}
      {supports(native, 'keepRunning') && (
        <SettingRow
          title="Keep Mates running in the background"
          hint={
            local
              ? 'Closing the window keeps chats, schedules and tasks running. When this is off, closing the window quits Mates.'
              : 'Closing the window keeps Mates in the menu bar or tray. When this is off, closing the window quits Mates.'
          }
        >
          <BehaviorSwitch native={native} field="keepRunning" label="Keep running" />
        </SettingRow>
      )}
      {local && supports(native, 'keepAwake') && (
        <>
          <SettingRow
            title="Keep this computer awake"
            hint="Schedules run on time while the computer is connected to power. The display can still turn off, and closing a laptop lid still puts it to sleep."
          >
            <BehaviorSwitch native={native} field="keepAwake" label="Keep awake" />
          </SettingRow>
          <SettingRow
            title="Also on battery"
            hint="Keep the computer awake on battery power too. The battery runs down faster."
          >
            <BehaviorSwitch
              native={native}
              field="keepAwakeOnBattery"
              label="Also on battery"
              disabled={!native.settings.keepAwake}
            />
          </SettingRow>
        </>
      )}
    </div>
  );
}

function updateSummary(status: DesktopUpdateStatus) {
  if (status.readyVersion) return `Mates ${status.readyVersion} is ready. Restart to use it.`;
  if (status.phase === 'checking') return 'Checking for updates…';
  if (status.phase === 'preparing') return 'Preparing the update…';
  if (status.phase === 'downloading')
    return status.progress === undefined
      ? 'Downloading the update…'
      : `Downloading the update… ${status.progress}%`;
  return 'Checked every six hours while Mates is open.';
}

export function UpdateSettings({ native }: { native: NativeSettings }) {
  const [status, setStatus] = useState<DesktopUpdateStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let received = false;
    const unsubscribe = subscribeDesktopUpdateStatus((value) => {
      received = true;
      setStatus(value);
    });
    void desktopUpdateStatus()
      ?.then((value) => {
        if (!received) setStatus(value);
      })
      .catch((cause) => setError(errorMessage(cause)));
    return unsubscribe;
  }, []);
  function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    void action()
      .catch((cause) => setError(errorMessage(cause)))
      .finally(() => setBusy(false));
  }
  const failure = status?.failure && !status.failure.dismissed ? status.failure : undefined;
  const available = status?.available !== false;
  return (
    <>
      <div className="account-region">
        {status && (
          <SettingRow
            title={status.version ? `Mates ${status.version}` : 'This version'}
            hint={available ? updateSummary(status) : 'This build of Mates does not update itself.'}
          >
            {available &&
              (status.readyVersion ? (
                <Button
                  size="sm"
                  disabled={busy || status.checking}
                  onClick={() => run(restartDesktopUpdate)}
                >
                  Restart to update
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || status.checking}
                  onClick={() => run(checkDesktopUpdates)}
                >
                  {status.checking ? 'Checking…' : 'Check for updates'}
                </Button>
              ))}
          </SettingRow>
        )}
        <SettingRow title="Restart Mates" hint="Mates asks first if it is still working.">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => run(restartDesktopApp)}
          >
            Restart
          </Button>
        </SettingRow>
        {available && supports(native, 'downloadUpdates') && (
          <SettingRow
            title="Automatically download updates"
            hint="Check for and download new versions in the background. When this is off, use Check for updates."
          >
            <BehaviorSwitch
              native={native}
              field="downloadUpdates"
              label="Automatically download updates"
            />
          </SettingRow>
        )}
        {available && supports(native, 'installUpdates') && (
          <SettingRow
            title="Install updates automatically"
            hint="Restart into a downloaded update when no chat reply, task or schedule is running and no Mates window is in front."
          >
            <BehaviorSwitch
              native={native}
              field="installUpdates"
              label="Install updates automatically"
            />
          </SettingRow>
        )}
      </div>
      {failure && <Notice>{failure.message}</Notice>}
      {error && <Notice>{error}</Notice>}
    </>
  );
}
