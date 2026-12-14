import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { ArrowLeft, ArrowUpRight } from './icons';
import { LineIcon, type LineIconName } from './line-icons';
import { SettingRow } from './setting-row';
import type { AccountControls, AccountTab } from './account-menu';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Notice,
  Switch,
} from './ui';
import { DataSharing } from './data-sharing';
import { LocalFilesSettings } from './local-files-settings';
import { ComputerUseSettings } from './computer-use-settings';
import {
  AppBehaviorSettings,
  BillingSettings,
  ChannelSettings,
  DockSettings,
  InviteSettings,
  IslandSettings,
  KeyboardSettings,
  LimitsSettings,
  MobileSettings,
  ProfileSettings,
  UpdateSettings,
  ChatPreferences,
} from './preview-settings';
import { ModelSettings } from './models';
import { VoiceSettings } from './voice-settings';
import { Memory, type MemoryNavigationState } from '../pages/memory';
import { AppearancePreferences, GeneralPreferences, QuietHours } from './settings-preferences';
import { SettingsDraftContext, useSettingsDrafts } from './settings-drafts';
import { BrowserNotificationSettings } from './browser-notifications';
import { useDesktopSettings } from './desktop-settings';
import {
  desktopRuntimeAvailable,
  desktopSettingsAvailable,
  removeDesktopData,
} from '../lib/desktop';
import { guardNavigation } from '../lib/navigation';
import { captureAnalytics, type AnalyticsProperties } from '../lib/analytics';
import { errorMessage } from '../lib/api';

export const settingsSections = [
  {
    id: 'general',
    label: 'General',
    path: '/settings',
    icon: 'gear',
    group: '',
    description: 'Choose how chats work and what Nod shares.',
    preview: false,
  },
  {
    id: 'appearance',
    label: 'Appearance',
    path: '/settings/appearance',
    icon: 'palette',
    group: '',
    description: 'Choose the theme and text size.',
    preview: false,
  },
  {
    id: 'notifications',
    label: 'Notifications',
    path: '/settings/notifications',
    icon: 'bell',
    group: '',
    description: 'Choose how Nod alerts you.',
    preview: false,
  },
  {
    id: 'voice',
    label: 'Voice',
    path: '/settings/voice',
    icon: 'mic',
    group: '',
    description: 'Choose how dictation and spoken replies work.',
    preview: false,
  },
  {
    id: 'keyboard',
    label: 'Keyboard',
    path: '/settings/keyboard',
    icon: 'kbd',
    group: '',
    description: 'Change the keyboard shortcuts on this device.',
    preview: true,
  },
  {
    id: 'models',
    label: 'Models',
    path: '/settings/models',
    icon: 'chip',
    group: 'Nod',
    description: 'Choose the models Nod uses.',
    preview: false,
  },
  {
    id: 'limits',
    label: 'Limits & rules',
    path: '/settings/limits',
    icon: 'coins',
    group: 'Nod',
    description: 'Choose how much Nod can spend and do without asking.',
    preview: true,
  },
  {
    id: 'memory',
    label: 'Memory',
    path: '/settings/memory',
    icon: 'mem',
    group: 'Nod',
    description: 'What Nod remembers about you, and the skills it learned.',
    preview: false,
  },
  {
    id: 'channels',
    label: 'Telegram & WhatsApp',
    path: '/settings/channels',
    icon: 'send',
    group: 'Nod',
    description: 'Talk to Nod from your phone. Both add to the same conversation as the app.',
    preview: true,
  },
  {
    id: 'privacy',
    label: 'Privacy & data',
    path: '/settings/privacy',
    icon: 'privacy',
    group: 'Nod',
    description: 'Choose what Nod shares and what it can open on this computer.',
    preview: false,
  },
  {
    id: 'profile',
    label: 'Profile',
    path: '/settings/profile',
    icon: 'user',
    group: 'Account',
    description: 'Manage how you appear in Nod.',
    preview: true,
  },
  {
    id: 'billing',
    label: 'Billing',
    path: '/settings/billing',
    icon: 'card',
    group: 'Account',
    description: 'Each server has its own plan. Stripe handles the payment.',
    preview: true,
  },
  {
    id: 'invite',
    label: 'Invite friends',
    path: '/settings/invite',
    icon: 'gift',
    group: 'Account',
    description: 'Your invite link, your credit and the friends who joined.',
    preview: true,
  },
  {
    id: 'mobile',
    label: 'Mobile Connect',
    path: '/settings/mobile',
    icon: 'phone',
    group: 'Account',
    description: 'Sign in securely on your phone.',
    preview: true,
  },
  {
    id: 'behavior',
    label: 'App behavior',
    path: '/settings/app-behavior',
    icon: 'power',
    group: 'This computer',
    description: 'Choose how Nod starts and runs on this computer.',
    preview: true,
  },
  {
    id: 'island',
    label: 'Dynamic Island',
    path: '/settings/dynamic-island',
    icon: 'paneltop',
    group: 'This computer',
    description: 'Choose when the island shows and how large it is.',
    preview: true,
  },
  {
    id: 'dock',
    label: 'Agent dock',
    path: '/settings/agent-dock',
    icon: 'panel',
    group: 'This computer',
    description: 'Choose where the dock shows and which agents are on it.',
    preview: true,
  },
  {
    id: 'computer',
    label: 'Computer use',
    path: '/settings/computer-use',
    icon: 'cursor',
    group: 'This computer',
    description: 'Let Nod use apps on this computer.',
    preview: false,
  },
  {
    id: 'updates',
    label: 'Updates',
    path: '/settings/updates',
    icon: 'update',
    group: 'This computer',
    description: 'Keep Nod current on this computer.',
    preview: true,
  },
] as const satisfies readonly {
  id: string;
  label: string;
  path: string;
  icon: LineIconName;
  group: string;
  description: string;
  preview: boolean;
}[];

type SectionId = (typeof settingsSections)[number]['id'];

export function isSettingsPage(path: string) {
  return settingsSections.some((section) => section.path === path);
}

export function AccountSettings({
  account,
  open,
  initialTab,
  openRequest,
  onOpenChange,
  onReplayOnboarding,
  onTabChange,
  onOpenSource,
}: {
  account: AccountControls;
  open: boolean;
  initialTab: AccountTab;
  openRequest: number;
  onOpenChange(open: boolean): void;
  onReplayOnboarding?(): void;
  onTabChange?(tab: AccountTab, replace?: boolean): void;
  onOpenSource?(messageId: string): void;
}) {
  const id = useId();
  const desktop = desktopSettingsAvailable();
  const native = useDesktopSettings(desktop && open);
  const { drafts, register } = useSettingsDrafts();
  const selected =
    settingsSections.find((section) => section.label === initialTab) ?? settingsSections[0];
  const [section, setSection] = useState<string>(selected.id);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState('');
  const [privacyError, setPrivacyError] = useState('');
  const [removing, setRemoving] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const exitAction = useRef<(() => void) | null>(null);
  const memorySourceView = useRef<{ ownerId: string; view: MemoryNavigationState } | null>(null);
  const allowExit = useRef(false);
  const active = useRef(true);
  const current = useRef({ drafts, busy: false });
  const busy =
    saving ||
    voiceBusy ||
    native.busy ||
    account.saving ||
    removing ||
    drafts.some((draft) => draft.busy);
  current.current = { drafts, busy };
  const changed = drafts.filter((draft) => draft.changes.length);
  const changes = changed.flatMap((draft) => draft.changes);
  const recorded = useRef('');
  const runExit = useCallback((action: () => void) => {
    allowExit.current = true;
    action();
    queueMicrotask(() => {
      allowExit.current = false;
    });
  }, []);
  const requestExit = useCallback(
    (action: () => void) => {
      if (current.current.busy) {
        setError('Wait for the current change to finish.');
        return false;
      }
      if (current.current.drafts.some((draft) => draft.changes.length)) {
        exitAction.current = action;
        setReview(true);
        return false;
      }
      runExit(action);
      return true;
    },
    [runExit],
  );
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    return guardNavigation((path, proceed) => {
      if (allowExit.current || isSettingsPage(path.split(/[?#]/, 1)[0])) return true;
      if (!current.current.busy && !current.current.drafts.some((draft) => draft.changes.length))
        return true;
      requestExit(proceed);
      return false;
    });
  }, [open, requestExit]);
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (
        open &&
        (current.current.busy || current.current.drafts.some((draft) => draft.changes.length))
      )
        event.preventDefault();
    };
    window.addEventListener('beforeunload', unload);
    return () => window.removeEventListener('beforeunload', unload);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      const overlays = document.querySelectorAll<HTMLElement>(
        '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="combobox"][aria-expanded="true"], dialog[open]',
      );
      if (
        [...overlays].some(
          (overlay) =>
            !overlay.closest('[hidden], [inert]') &&
            overlay.dataset.state !== 'closed' &&
            overlay.getClientRects().length &&
            getComputedStyle(overlay).visibility !== 'hidden',
        )
      )
        return;
      event.preventDefault();
      requestExit(() => onOpenChange(false));
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [open, onOpenChange, requestExit]);
  function choose(target: string, focus = true) {
    setSection(target);
    if (content.current) content.current.scrollTop = 0;
    if (focus)
      requestAnimationFrame(() =>
        document.getElementById(`${id}-${target}`)?.focus({ preventScroll: true }),
      );
  }
  useLayoutEffect(() => {
    if (!open) {
      setReview(false);
      exitAction.current = null;
      return;
    }
    setError('');
    memorySourceView.current = null;
    choose(selected.id);
  }, [open, selected.id, openRequest]);
  useEffect(() => {
    if (!open) return;
    const key = `${openRequest}:${section}`;
    if (recorded.current === key) return;
    recorded.current = key;
    if (settingsSections.find((entry) => entry.id === section)?.preview) return;
    captureAnalytics('settings_viewed', {
      tab: section as AnalyticsProperties<'settings_viewed'>['tab'],
    });
  }, [open, openRequest, section]);
  async function saveAll(leave: boolean) {
    if (current.current.busy) return;
    const pending = current.current.drafts.filter((draft) => draft.changes.length);
    setSaving(true);
    setError('');
    let success = true;
    for (const draft of pending) {
      const latest = current.current.drafts.find((entry) => entry.id === draft.id);
      if (!latest || latest.revision !== draft.revision) {
        if (latest?.changes.length) success = false;
        continue;
      }
      try {
        if (!(await draft.save())) success = false;
      } catch (cause) {
        success = false;
        if (active.current) setError(errorMessage(cause));
      }
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    if (!active.current) return;
    setSaving(false);
    if (!success || current.current.drafts.some((draft) => draft.changes.length)) {
      setError('Some changes still need attention. Your edits are kept.');
      return;
    }
    setReview(false);
    if (leave && exitAction.current) {
      const action = exitAction.current;
      exitAction.current = null;
      runExit(action);
    }
  }
  function discardAll(leave: boolean) {
    if (current.current.busy) return;
    for (const draft of current.current.drafts) draft.discard();
    setError('');
    setReview(false);
    if (leave && exitAction.current) {
      const action = exitAction.current;
      exitAction.current = null;
      runExit(action);
    }
  }
  const source = (messageId: string, view: MemoryNavigationState) =>
    requestExit(() => {
      memorySourceView.current = { ownerId: account.user.id, view };
      if (onOpenSource) onOpenSource(messageId);
      else window.dispatchEvent(new CustomEvent('nod:focus-message', { detail: { messageId } }));
    });
  const category = (key: SectionId, body: ReactNode, className?: string) => {
    const meta = settingsSections.find((entry) => entry.id === key)!;
    return (
      <section
        className={className ? `settings-category ${className}` : 'settings-category'}
        hidden={section !== key}
        aria-labelledby={`${id}-${key}`}
      >
        <header className="settings-category-head">
          <h2 id={`${id}-${key}`} tabIndex={-1}>
            {meta.label}
          </h2>
          <p>{meta.description}</p>
        </header>
        {body}
      </section>
    );
  };
  return (
    <SettingsDraftContext.Provider value={register}>
      <section
        className="account-settings settings-page"
        hidden={!open}
        aria-labelledby={`${id}-heading`}
      >
        {open && (
          <>
            <aside className="settings-sidebar">
              <header>
                <h1 id={`${id}-heading`} ref={title} tabIndex={-1}>
                  Settings
                </h1>
              </header>
              <nav aria-label="Settings categories">
                {settingsSections.map(({ id: key, label, icon, group }, index) => (
                  <div key={key} className="settings-nav-entry">
                    {group && settingsSections[index - 1]?.group !== group && (
                      <h3 className="settings-nav-group">{group}</h3>
                    )}
                    <button
                      type="button"
                      className="settings-nav-item"
                      aria-current={section === key ? 'page' : undefined}
                      onClick={() => {
                        choose(key, false);
                        onTabChange?.(label);
                      }}
                    >
                      <LineIcon name={icon} size={16} />
                      <span>{label}</span>
                      {changed.some((draft) => draft.id.toLowerCase().startsWith(key)) && (
                        <span className="settings-dirty-dot" aria-label="Unsaved changes" />
                      )}
                    </button>
                  </div>
                ))}
              </nav>
              <Button
                className="settings-back"
                variant="ghost"
                onClick={() => requestExit(() => onOpenChange(false))}
                title="Back"
                shortcut="Esc"
              >
                <ArrowLeft size={18} aria-hidden="true" />
                Back
              </Button>
            </aside>
            <div className="settings-main">
              <div className="settings-scroll" ref={content}>
                <div className="account-settings-body">
                  {native.error && (
                    <Notice>
                      {native.error}
                      {!native.settings && (
                        <Button variant="ghost" size="sm" onClick={() => void native.refresh()}>
                          Try again
                        </Button>
                      )}
                    </Notice>
                  )}
                  {category(
                    'general',
                    <>
                      <ChatPreferences />
                      <GeneralPreferences
                        native={native}
                        desktop={desktop}
                        onReplayOnboarding={
                          onReplayOnboarding && (() => requestExit(onReplayOnboarding))
                        }
                      />
                    </>,
                  )}
                  {category(
                    'appearance',
                    <AppearancePreferences account={account} native={native} desktop={desktop} />,
                  )}
                  {category(
                    'notifications',
                    <>
                      {desktop ? (
                        <div className="settings-group">
                          <h3 className="settings-group-title">Desktop</h3>
                          <section className="account-region">
                            <SettingRow
                              title="Notifications"
                              hint="If they don’t appear, check your computer’s notification and Focus settings."
                            >
                              <Switch
                                checked={native.settings?.notifications ?? false}
                                disabled={native.busy || !native.settings}
                                aria-label="Notifications"
                                onCheckedChange={(notifications) =>
                                  void native.save({ notifications }).catch(() => {})
                                }
                              />
                            </SettingRow>
                          </section>
                        </div>
                      ) : (
                        <div className="settings-group">
                          <h3 className="settings-group-title">This browser</h3>
                          <BrowserNotificationSettings ownerId={account.user.id} />
                        </div>
                      )}
                      <div className="settings-group">
                        <h3 className="settings-group-title">Nod</h3>
                        <QuietHours />
                      </div>
                    </>,
                  )}
                  {category('voice', <VoiceSettings onBusyChange={setVoiceBusy} />)}
                  {category('models', <ModelSettings />)}
                  {category(
                    'memory',
                    <Memory
                      onDone={() => requestExit(() => onOpenChange(false))}
                      onOpenSource={source}
                      initialView={
                        memorySourceView.current?.ownerId === account.user.id
                          ? memorySourceView.current.view
                          : undefined
                      }
                    />,
                    'settings-memory',
                  )}
                  {category(
                    'privacy',
                    <>
                      <DataSharing
                        className="settings-data-sharing"
                        usage={account.usageData}
                        traces={account.traces}
                      />
                      <section className="account-region">
                        <SettingRow
                          title="Share usage data"
                          hint="Share how you use Nod, including your onboarding answers and your email if you gave it, without your messages or screen recordings."
                        >
                          <Switch
                            checked={account.usageData}
                            disabled={account.saving}
                            aria-label="Share usage data"
                            onCheckedChange={(usageData) => {
                              setPrivacyError('');
                              void account.onUsageData(usageData).catch((cause) => {
                                if (active.current) setPrivacyError(errorMessage(cause));
                              });
                            }}
                          />
                        </SettingRow>
                        {account.traces !== undefined && (
                          <SettingRow
                            title="Share conversation traces"
                            hint="Help improve replies. Kept for 14 days. Never used to train AI models."
                          >
                            <Switch
                              checked={account.traces}
                              disabled={account.saving}
                              aria-label="Share conversation traces"
                              onCheckedChange={(traces) => {
                                setPrivacyError('');
                                void account.onTraces(traces).catch((cause) => {
                                  if (active.current) setPrivacyError(errorMessage(cause));
                                });
                              }}
                            />
                          </SettingRow>
                        )}
                      </section>
                      <LocalFilesSettings />
                      {desktopRuntimeAvailable() && (
                        <section className="account-region">
                          <SettingRow
                            title="Remove all data"
                            hint="Erase the data on this computer and start setup again."
                          >
                            <Button
                              variant="destructive"
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                requestExit(() => {
                                  setRemoving(true);
                                  setPrivacyError('');
                                  void removeDesktopData()
                                    .catch((cause) => {
                                      if (active.current) setPrivacyError(errorMessage(cause));
                                    })
                                    .finally(() => {
                                      if (active.current) setRemoving(false);
                                    });
                                })
                              }
                            >
                              Remove all data
                            </Button>
                          </SettingRow>
                        </section>
                      )}
                      {privacyError && <Notice>{privacyError}</Notice>}
                    </>,
                  )}
                  {category('keyboard', <KeyboardSettings />)}
                  {category('limits', <LimitsSettings />)}
                  {category('channels', <ChannelSettings />)}
                  {category('profile', <ProfileSettings email={account.user.email ?? undefined} />)}
                  {category('billing', <BillingSettings />)}
                  {category('invite', <InviteSettings />)}
                  {category('mobile', <MobileSettings />)}
                  {category('behavior', <AppBehaviorSettings />)}
                  {category('island', <IslandSettings />)}
                  {category('dock', <DockSettings />)}
                  {category('computer', <ComputerUseSettings />)}
                  {category('updates', <UpdateSettings />)}
                </div>
              </div>
              {(changes.length > 0 || error) && (
                <footer className="settings-save-bar">
                  <div>
                    {error ? (
                      <p className="settings-save-error" role="alert">
                        {error}
                      </p>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          exitAction.current = null;
                          setReview(true);
                        }}
                      >
                        {changes.length} unsaved {changes.length === 1 ? 'change' : 'changes'}
                      </Button>
                    )}
                  </div>
                  {changes.length > 0 && (
                    <div className="settings-save-actions">
                      <Button variant="ghost" disabled={busy} onClick={() => discardAll(false)}>
                        Discard
                      </Button>
                      <Button disabled={busy} onClick={() => void saveAll(false)}>
                        {saving ? 'Saving…' : 'Save changes'}
                      </Button>
                    </div>
                  )}
                </footer>
              )}
            </div>
          </>
        )}
      </section>
      <Dialog
        open={open && review}
        onOpenChange={(next) => {
          if (!saving) {
            setReview(next);
            if (!next) exitAction.current = null;
          }
        }}
      >
        <DialogContent
          className="settings-review-dialog"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            reviewTitle.current?.focus();
          }}
        >
          <DialogTitle ref={reviewTitle} tabIndex={-1}>
            {exitAction.current ? 'Save your changes?' : 'Unsaved changes'}
          </DialogTitle>
          <DialogDescription>
            {exitAction.current
              ? 'Review your edits before leaving Settings.'
              : 'These changes haven’t been saved.'}
          </DialogDescription>
          <dl className="settings-change-list">
            {changes.map((change, index) => (
              <div key={`${change.label}-${index}`}>
                <dt>{change.label}</dt>
                <dd>
                  <span>{change.before || 'Not set'}</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                  <strong>{change.after || 'Not set'}</strong>
                </dd>
              </div>
            ))}
          </dl>
          {error && <Notice>{error}</Notice>}
          <div className="dialog-actions">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setReview(false);
                exitAction.current = null;
              }}
            >
              Keep editing
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => discardAll(Boolean(exitAction.current))}
            >
              Discard
            </Button>
            <Button disabled={busy} onClick={() => void saveAll(Boolean(exitAction.current))}>
              {saving ? 'Saving…' : exitAction.current ? 'Save and continue' : 'Save changes'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </SettingsDraftContext.Provider>
  );
}
