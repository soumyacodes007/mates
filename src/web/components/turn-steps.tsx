import type { TrustStep } from '../../shared/trust';
import { usePageData } from '../hooks/use-page-data';
import { Loading, Notice } from './ui';

export function TurnSteps({ turnId }: { turnId: string }) {
  const { data, error } = usePageData<{ steps: TrustStep[]; total: number }>(
    `/api/trust/entries/${turnId}/steps`,
  );
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <Loading label="Loading steps…" />;
  const steps = data.steps.filter((step) => step.kind !== 'model' && step.kind !== 'reply');
  if (!steps.length) return <p className="turn-steps-empty">No steps were recorded.</p>;
  return (
    <ol className="turn-steps" aria-label="Steps">
      {steps.map((step, index) => (
        <li
          key={index}
          data-kind={step.kind}
          data-helper={step.helper ? 'true' : undefined}
          data-failed={step.failed ? 'true' : undefined}
        >
          {step.helper ? 'Helper · ' : ''}
          {step.command ? step.command.command : step.title}
          {!step.command && step.detail ? ` · ${step.detail}` : ''}
          {step.failed ? ' · failed' : ''}
        </li>
      ))}
      {data.total > data.steps.length && (
        <li className="turn-steps-more">More steps are in Usage.</li>
      )}
    </ol>
  );
}
