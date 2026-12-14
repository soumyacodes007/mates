import { useState, type ReactNode } from 'react';
import type { TrustView } from '../../shared/trust';
import { usePageData } from '../hooks/use-page-data';
import { money } from '../lib/money';
import { navigate } from '../lib/navigation';
import { LineIcon } from './line-icons';
import { SettingRow } from './setting-row';
import { Button, Switch } from './ui';

function PreviewNote({ children }: { children?: ReactNode }) {
  return (
    <p className="settings-preview-note">
      {children ??
        'Preview: this screen is not connected to Nod yet, so changes here are not saved.'}
    </p>
  );
}

function Select({ value, label, onClick }: { value: string; label: string; onClick?(): void }) {
  return (
    <button type="button" className="settings-select" aria-label={label} onClick={onClick}>
      {value}
      <LineIcon name="chev" size={14} strokeWidth={2} />
    </button>
  );
}

function Toggle({ label, initial }: { label: string; initial: boolean }) {
  const [checked, setChecked] = useState(initial);
  return <Switch checked={checked} aria-label={label} onCheckedChange={setChecked} />;
}

function Group({
  title,
  children,
  note,
}: {
  title: string;
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <section className="settings-group">
      <h3 className="settings-group-title">{title}</h3>
      <div className="account-region">{children}</div>
      {note && <p className="settings-group-note">{note}</p>}
    </section>
  );
}

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const primary = mac ? '⌘' : 'Ctrl';
const shortcuts: [string, string[]][] = [
  ['New agent', [primary, 'N']],
  ['Search everything', [primary, 'K']],
  ['Search in chat', [primary, 'F']],
  ['Focus the message box', [primary, 'L']],
  ['Go back', [mac ? '⌘' : 'Alt', '←']],
  ['Go forward', [mac ? '⌘' : 'Alt', '→']],
  ['Show or hide the sidebar', [primary, 'B']],
  ['Open settings', [primary, ',']],
  ['Stop all agents', [primary, 'Shift', '.']],
];

export function KeyboardSettings() {
  return (
    <>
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
      <PreviewNote />
    </>
  );
}

const exampleRules = [
  'Always ask me before you send email outside my company.',
  'You can reply to my landlord about repairs without asking.',
  'Manage my Gmail labels, filters and archiving without asking. Always ask before permanently deleting email.',
];

export function LimitsSettings() {
  const { data } = usePageData<TrustView>('/api/trust');
  const [rules, setRules] = useState(exampleRules);
  const monthly = data?.limit ? money(data.limit.monthlyUsd) : 'No limit';
  const allowance = data?.preparation ? money(data.preparation.monthlyUsd) : '$5.00';
  const month = data
    ? new Date(data.month.start).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' })
    : '';
  const toUsage = () => navigate('/usage');
  return (
    <>
      <Group
        title="Spending"
        note={
          data &&
          (data.limit
            ? `Your usage is ${money(data.month.spentUsd)} of ${monthly} in ${month}. Change these on the Usage page.`
            : `Your usage is ${money(data.month.spentUsd)} in ${month}. Change these on the Usage page.`)
        }
      >
        <SettingRow title="Monthly limit" hint="At the limit, new requests pause.">
          <Select value={monthly} label="Monthly limit" onClick={toUsage} />
        </SettingRow>
        <SettingRow
          title="Monthly preparation allowance"
          hint="At the allowance, automatic preparation pauses."
        >
          <Select value={allowance} label="Monthly preparation allowance" onClick={toUsage} />
        </SettingRow>
      </Group>
      <Group
        title="Rules"
        note="Preview: these are example rules. Nod sets rules when you tell it in chat; ask “Show my rules” to see yours."
      >
        {rules.map((rule) => (
          <SettingRow key={rule} title={rule}>
            <Button
              variant="ghost"
              size="icon"
              className="settings-row-remove"
              aria-label="Remove rule"
              onClick={() => setRules((items) => items.filter((item) => item !== rule))}
            >
              <LineIcon name="x" size={16} />
            </Button>
          </SettingRow>
        ))}
      </Group>
    </>
  );
}

type ChannelsData = { channels: { provider: string; status: string }[] };
const channelProviders = [
  { id: 'telegram', name: 'Telegram', hint: 'Message Nod in a private chat with your bot.' },
  { id: 'whatsapp', name: 'WhatsApp', hint: 'Chat with Nod in WhatsApp.' },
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

export function ProfileSettings({ email }: { email?: string }) {
  return (
    <>
      <div className="account-region">
        <SettingRow title="Email" hint="Used to sign in to Nod.">
          <span className="settings-value">{email || 'Not signed in'}</span>
        </SettingRow>
        <SettingRow
          title="Account sessions"
          hint="Sessions stay signed in until you log out or disconnect them. Disconnecting also ends this account's active remote connections."
        >
          <Button variant="outline" size="sm">
            Manage
          </Button>
        </SettingRow>
      </div>
      <PreviewNote />
    </>
  );
}

export function BillingSettings() {
  return (
    <>
      <Group title="Server plans">
        <SettingRow title="This computer" hint="Standard · 20 GB · Renews on Dec 27">
          <span className="settings-value">$12 / month</span>
        </SettingRow>
      </Group>
      <div className="account-region">
        <SettingRow title="Payment method and invoices">
          <Button variant="outline" size="sm">
            Open
          </Button>
        </SettingRow>
      </div>
      <PreviewNote />
    </>
  );
}

export function InviteSettings() {
  return (
    <>
      <div className="account-region">
        <SettingRow
          title="Your invite link"
          hint="Share it with friends. You both get credit when they join."
          extra={
            <div className="settings-invite-link">
              <span>nod.app/invite/7Q2M</span>
              <Button variant="outline" size="sm">
                <LineIcon name="copy2" size={14} strokeWidth={2} />
                Copy link
              </Button>
            </div>
          }
        />
      </div>
      <Group title="Friends who joined">
        <SettingRow title="Priya Shah" hint="Joined Nov 12">
          <span className="settings-value is-positive">+$5 credit</span>
        </SettingRow>
      </Group>
      <PreviewNote />
    </>
  );
}

export function MobileSettings() {
  return (
    <>
      <Group title="Your phones" note="Phones that use Nod with this account.">
        <SettingRow title="Pixel 9" hint="Last active: today, 10:14 PM">
          <Button variant="ghost" size="sm">
            Disconnect
          </Button>
        </SettingRow>
      </Group>
      <div className="account-region">
        <SettingRow title="Add phone" hint="Is Nod installed on the phone?">
          <Button variant="secondary" className="settings-accent-button" size="sm">
            <LineIcon name="plus" size={14} strokeWidth={2} />
            Add phone
          </Button>
        </SettingRow>
        <SettingRow title="Permanent link" hint="For a phone that you sign in often">
          <Button variant="outline" size="sm">
            Create link
          </Button>
        </SettingRow>
      </div>
      <PreviewNote />
    </>
  );
}

function SwitchRows({ rows }: { rows: [string, string | undefined, ReactNode][] }) {
  return (
    <>
      <div className="account-region">
        {rows.map(([title, hint, control]) => (
          <SettingRow key={title} title={title} hint={hint}>
            {control}
          </SettingRow>
        ))}
      </div>
      <PreviewNote />
    </>
  );
}

export function AppBehaviorSettings() {
  return (
    <SwitchRows
      rows={[
        [
          'Launch Nod at login',
          'Open the app when you sign in to this computer.',
          <Toggle label="Launch at login" initial />,
        ],
        [
          'Restore the last workspace on launch',
          'Open the workspace and tasks from your previous session.',
          <Toggle label="Restore workspace" initial />,
        ],
        [
          'Keep Nod running in the background',
          'Keep active tasks running after you close the window.',
          <Toggle label="Keep running" initial />,
        ],
        [
          'Keep this computer awake',
          'Routines run on time while the computer is connected to power. The display can still turn off.',
          <Toggle label="Keep awake" initial />,
        ],
        [
          'Also on battery',
          'Keep the computer awake on battery power too. The battery runs down faster.',
          <Toggle label="Also on battery" initial={false} />,
        ],
      ]}
    />
  );
}

export function IslandSettings() {
  return (
    <SwitchRows
      rows={[
        [
          'Show status at the top of the screen',
          'Show agent activity and items that need attention at the top of each display.',
          <Toggle label="Show status" initial />,
        ],
        [
          'Show idle island',
          'Show the Nod logo and greeting when no status is active.',
          <Toggle label="Show idle island" initial={false} />,
        ],
        [
          'Show on additional displays',
          'Show Dynamic Island on connected external displays.',
          <Toggle label="Show on additional displays" initial={false} />,
        ],
        [
          'Size',
          'On a display with a notch, the island is never smaller than the notch.',
          <Select value="Medium" label="Size" />,
        ],
      ]}
    />
  );
}

export function DockSettings() {
  return (
    <SwitchRows
      rows={[
        [
          'Show the agent dock',
          'Show your agents at the screen edge, ready for a quick chat.',
          <Toggle label="Show the agent dock" initial />,
        ],
        [
          'Position',
          'Above other apps keeps the dock on screen when Nod is in the background.',
          <Select value="Above other apps" label="Position" />,
        ],
        [
          'Display',
          'If that display is not connected, the dock goes to the display of the Nod window.',
          <Select value="Main display" label="Display" />,
        ],
        [
          'Dock size',
          'Drag to change the size of the dock above the other apps. In the main window, the dock follows the interface size.',
          <Select value="Medium" label="Dock size" />,
        ],
        [
          'Agents on the dock',
          undefined,
          <span className="settings-dock-agents">
            {[24, 18, 16].map((size) => (
              <img key={size} src={`/bots/orbkin-${size}.png`} alt="" width={24} height={24} />
            ))}
          </span>,
        ],
      ]}
    />
  );
}

export function UpdateSettings() {
  return (
    <SwitchRows
      rows={[
        [
          'Update track',
          'Stable receives tested Nod releases.',
          <Select value="Stable" label="Update track" />,
        ],
        [
          'Restart Nod',
          undefined,
          <Button variant="outline" size="sm">
            Restart
          </Button>,
        ],
        [
          'Automatically download updates',
          'Download new versions when they become available.',
          <Toggle label="Automatically download updates" initial />,
        ],
        [
          'Install updates automatically',
          'Nod restarts into a downloaded update when the agents are idle.',
          <Toggle label="Install updates automatically" initial />,
        ],
      ]}
    />
  );
}

export function ChatPreferences() {
  return (
    <>
      <div className="account-region">
        <SettingRow
          title="Send shortcut"
          hint="Choose the keys that send a message on this device and browser."
        >
          <Select value="Enter to send" label="Send shortcut" />
        </SettingRow>
        <SettingRow
          title="Sort chats"
          hint="Choose how the sidebar sorts chats on this device. Manual and Recent activity turn off the Unread group."
        >
          <Select value="Unread in a group" label="Sort chats" />
        </SettingRow>
        <SettingRow
          title="Show agent steps"
          hint="Open the thinking, tool steps and memory changes of each turn by default on this device and browser."
        >
          <Toggle label="Show agent steps" initial />
        </SettingRow>
        <SettingRow
          title="Compact message actions"
          hint="Show React, Reply and More beside a message, and the time between messages. When this is off, every action and the time show under each message."
        >
          <Toggle label="Compact message actions" initial />
        </SettingRow>
        <SettingRow
          title="Open external links in"
          hint="Links in chats, sign-in pages and billing pages open here. With Nod, only links in the main window’s chats with agents on this computer open in Nod. Other links open in the default browser."
        >
          <Select value="Default browser" label="Open external links in" />
        </SettingRow>
      </div>
      <PreviewNote>
        Preview: these chat settings aren't connected yet, so changes aren't saved.
      </PreviewNote>
    </>
  );
}
