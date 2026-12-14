import type { ReactNode } from 'react';

export function SettingRow({
  title,
  titleId,
  hint,
  extra,
  children,
  className,
}: {
  title: ReactNode;
  titleId?: string;
  hint?: ReactNode;
  extra?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={className ? `setting-row ${className}` : 'setting-row'}>
      <div className="setting-row-main">
        <div className="setting-row-text">
          <span className="setting-row-title" id={titleId}>
            {title}
          </span>
          {hint && <span className="setting-row-hint">{hint}</span>}
        </div>
        {children}
      </div>
      {extra}
    </div>
  );
}
