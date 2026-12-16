import { useEffect, useState } from 'react';
import { LineIcon } from './line-icons';
import { desktopPinAvailable, getDesktopPinned, setDesktopPinned } from '../lib/desktop';
import { errorMessage } from '../lib/api';

export function PinButton() {
  const [pinned, setPinned] = useState(false);
  const [error, setError] = useState('');
  const available = desktopPinAvailable();
  useEffect(() => {
    if (!available) return;
    let active = true;
    void getDesktopPinned().then(
      (value) => {
        if (active) setPinned(value);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [available]);
  if (!available) return null;
  const label = pinned ? 'Unpin' : 'Pin';
  return (
    <button
      type="button"
      className={`topbar-button${pinned ? ' is-active' : ''}`}
      aria-label={label}
      aria-pressed={pinned}
      title={
        error || (pinned ? 'Mates stays above other windows' : 'Keep Mates above other windows')
      }
      onClick={() => {
        setError('');
        void setDesktopPinned(!pinned).then(setPinned, (cause) =>
          setError(`Mates couldn’t change this: ${errorMessage(cause)}`),
        );
      }}
    >
      <LineIcon name="pin" size={16} />
    </button>
  );
}
