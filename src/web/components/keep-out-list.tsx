import { X } from './icons';
import { Button } from './ui';

export function KeepOutList({
  title,
  hint,
  items,
  removeLabel,
  disabled,
  mono,
  onRemove,
}: {
  title: string;
  hint: string;
  items: string[];
  removeLabel: (item: string) => string;
  disabled: boolean;
  mono?: boolean;
  onRemove: (item: string) => void;
}) {
  return (
    <div className="keep-out">
      <span className="keep-out-title">{title}</span>
      <p className="keep-out-hint">{hint}</p>
      {items.map((item) => (
        <div key={item} className="keep-out-item" data-mono={mono || undefined}>
          <span>{item}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={removeLabel(item)}
            disabled={disabled}
            onClick={() => onRemove(item)}
          >
            <X size={14} aria-hidden="true" />
          </Button>
        </div>
      ))}
    </div>
  );
}
