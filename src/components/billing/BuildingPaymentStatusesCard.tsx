import { useMemo, useState } from 'react';
import { useI18n } from '@/context/I18nContext';
import { useSettings } from '@/context/SettingsContext';
import { cn } from '@/lib/cn';
import { formatAmount, percent } from '@/lib/money';
import { periodLabel } from '@/lib/period';
import {
  selectPaymentStatusesForScope,
  type BuildingPaymentStatuses,
} from '@/lib/paymentStatuses';
import { PaymentStatusBadge } from '@/components/billing/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/Feedback';
import { SectionCard } from '@/components/ui/Page';

interface BuildingPaymentStatusesCardProps {
  data: BuildingPaymentStatuses;
  periodId: string | null;
  currentApartmentId: string | null;
  className?: string;
}

type StatusFilter = 'all' | 'paid' | 'unpaid';

export function BuildingPaymentStatusesCard({
  data,
  periodId,
  currentApartmentId,
  className,
}: BuildingPaymentStatusesCardProps) {
  const { t, lang } = useI18n();
  const { settings } = useSettings();
  const [filter, setFilter] = useState<StatusFilter>('all');

  const { rows, summary } = useMemo(
    () => selectPaymentStatusesForScope(data, periodId),
    [data, periodId],
  );

  const hasBothPaidAndUnpaid = summary.paid > 0 && summary.partial + summary.unpaid > 0;
  const activeFilter: StatusFilter = hasBothPaidAndUnpaid ? filter : 'all';

  const filteredRows = useMemo(() => {
    if (activeFilter === 'paid') return rows.filter((row) => row.status === 'paid');
    if (activeFilter === 'unpaid') {
      return rows.filter((row) => row.status === 'unpaid' || row.status === 'partial');
    }
    return rows;
  }, [rows, activeFilter]);

  const paidPct = summary.billed > 0 ? percent(summary.paid, summary.billed) : 0;
  const partialPct = summary.billed > 0 ? percent(summary.partial, summary.billed) : 0;

  return (
    <SectionCard
      title={t('my.buildingStatusesTitle')}
      collapsible
      description={
        periodId === null
          ? t('my.buildingStatusesSubtitleAll')
          : t('my.buildingStatusesSubtitle', { period: periodLabel(periodId, lang) })
      }
      actions={
        summary.billed > 0 ? (
          <Badge tone={summary.paid === summary.billed ? 'success' : 'neutral'}>
            {t('my.buildingStatusesSettled', { paid: summary.paid, billed: summary.billed })}
          </Badge>
        ) : null
      }
      className={className}
    >
      {rows.length === 0 ? (
        <EmptyState icon="home" title={t('my.buildingStatusesEmpty')} />
      ) : (
        <div className="space-y-4">
          {summary.billed > 0 ? (
            <div className="space-y-2">
              <div className="flex h-2 overflow-hidden rounded-full bg-slate-200">
                {paidPct > 0 ? (
                  <div className="h-full bg-emerald-500" style={{ width: `${paidPct}%` }} />
                ) : null}
                {partialPct > 0 ? (
                  <div className="h-full bg-amber-400" style={{ width: `${partialPct}%` }} />
                ) : null}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    {t('billing.paidFull')}: <strong className="tnum text-slate-700">{summary.paid}</strong>
                  </span>
                  {summary.partial > 0 ? (
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-amber-400" />
                      {t('billing.partial')}: <strong className="tnum text-slate-700">{summary.partial}</strong>
                    </span>
                  ) : null}
                  {summary.unpaid > 0 ? (
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-rose-400" />
                      {t('billing.unpaid')}: <strong className="tnum text-slate-700">{summary.unpaid}</strong>
                    </span>
                  ) : null}
                </div>

                {hasBothPaidAndUnpaid ? (
                  <div role="group" aria-label={t('periods.status')} className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
                    {(
                      [
                        { id: 'all', label: t('common.all') },
                        { id: 'paid', label: t('billing.paidFull') },
                        { id: 'unpaid', label: t('billing.unpaid') },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={activeFilter === option.id}
                        onClick={() => setFilter(option.id)}
                        className={cn(
                          'rounded-md px-2 py-1 text-xs font-medium transition-colors',
                          activeFilter === option.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-500 hover:text-slate-700',
                        )}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
            {filteredRows.map((row) => {
              const isMine = row.id === currentApartmentId;
              const meta = [row.floor, row.number ? `#${row.number}` : '']
                .filter(Boolean)
                .join(' · ');
              const hasAmounts =
                row.chargedMinor !== undefined &&
                row.paidMinor !== undefined &&
                row.outstandingMinor !== undefined &&
                (row.chargedMinor > 0 || row.paidMinor > 0);
              return (
                <li
                  key={row.id}
                  className={cn(
                    'rounded-xl border px-3 py-2.5',
                    isMine
                      ? 'border-brand-300 bg-brand-50/40'
                      : 'border-slate-200 bg-white',
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium text-slate-800">{row.name}</p>
                        {isMine ? (
                          <Badge tone="brand" className="uppercase">
                            {t('common.you')}
                          </Badge>
                        ) : null}
                      </div>
                      {meta ? <p className="tnum mt-0.5 text-xs text-slate-400">{meta}</p> : null}
                    </div>
                    <PaymentStatusBadge status={row.status} />
                  </div>
                  {hasAmounts ? (
                    <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-xs">
                      <span className="tnum text-slate-500">
                        {t('billing.charged')}:{' '}
                        <span className="font-medium text-slate-700">
                          {formatAmount(row.chargedMinor!, lang, settings.currency)}
                        </span>
                        {' · '}
                        {t('billing.paid')}:{' '}
                        <span className="font-medium text-emerald-700">
                          {formatAmount(row.paidMinor!, lang, settings.currency)}
                        </span>
                      </span>
                      {row.outstandingMinor! > 0 ? (
                        <span className="tnum font-semibold text-rose-600">
                          {t('billing.outstanding')}:{' '}
                          {formatAmount(row.outstandingMinor!, lang, settings.currency)}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </SectionCard>
  );
}
