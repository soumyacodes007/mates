import { memo } from 'react';
import { LineIcon } from './line-icons';
import { Tooltip } from './tooltip';
import { usePageData } from '../hooks/use-page-data';
import { money } from '../lib/money';
import type { TrustView } from '../../shared/trust';

const CIRCUMFERENCE = 2 * Math.PI * 15;

export const RailUsage = memo(function RailUsage({
  active,
  onNavigate,
}: {
  active: boolean;
  onNavigate(path: string): void;
}) {
  const { data } = usePageData<TrustView>('/api/trust');
  const spent = data?.month.spentUsd ?? 0;
  const budget = data?.limit?.monthlyUsd || data?.month.planUsd || 0;
  const share = budget ? Math.min(1, spent / budget) : 0;
  const label = data
    ? budget
      ? `Usage this month: ${money(spent)} of ${money(budget)}`
      : `Usage this month: ${money(spent)}`
    : 'Usage this month';
  const things = data?.week.things ?? 0;
  const done = `${things} ${things === 1 ? 'thing' : 'things'} done this week`;
  return (
    <>
      <Tooltip content={label} side="right">
        <button
          type="button"
          className="rail-usage"
          aria-label={label}
          aria-current={active ? 'page' : undefined}
          onClick={() => onNavigate('/usage')}
        >
          <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
            <circle cx="17" cy="17" r="15" className="rail-usage-track" />
            <circle
              cx="17"
              cy="17"
              r="15"
              className="rail-usage-value"
              strokeDasharray={`${share * CIRCUMFERENCE} 100`}
              transform="rotate(-90 17 17)"
            />
          </svg>
          <LineIcon name="spark" size={12} strokeWidth={1.8} fill="currentColor" />
        </button>
      </Tooltip>
      {data && (
        <Tooltip content={done} side="right">
          <button
            type="button"
            className="rail-done"
            aria-label={done}
            onClick={() => onNavigate('/usage')}
          >
            <LineIcon name="spark" size={14} strokeWidth={1.8} fill="currentColor" />
            <span>{things > 99 ? '99+' : things}</span>
          </button>
        </Tooltip>
      )}
    </>
  );
});
