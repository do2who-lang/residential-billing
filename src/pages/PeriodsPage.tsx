import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAllCharges } from '@/hooks/useCharges';
import { useAllPayments } from '@/hooks/usePayments';
import { usePeriods } from '@/hooks/usePeriods';
import { useServices } from '@/hooks/useServices';
import { useI18n } from '@/context/I18nContext';
import { useSettings } from '@/context/SettingsContext';
import { createPeriod, deletePeriod } from '@/api/periods';
import { errorKey } from '@/lib/errors';
import { formatMoney, percent } from '@/lib/money';
import { currentPeriodId, groupPeriodsByYear, periodLabel } from '@/lib/period';
import { cn } from '@/lib/cn';
import { PeriodStatusBadge } from '@/components/billing/StatusBadge';
import { Button, buttonClass } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { Banner, EmptyState, ErrorBlock, LoadingBlock } from '@/components/ui/Feedback';
import { Field, TextInput } from '@/components/ui/FormControls';
import { Icon } from '@/components/ui/Icon';
import { PageHeader } from '@/components/ui/Page';
import type { Period } from '@/types/models';

export function PeriodsPage() {
  const { t, lang } = useI18n();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const { periods, byId, loading, error } = usePeriods();
  const { byPeriod } = useAllCharges();
  const { payments } = useAllPayments();
  const { services } = useServices();

  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(currentPeriodId());
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [toDelete, setToDelete] = useState<Period | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const periodsByYear = useMemo(() => groupPeriodsByYear(periods), [periods]);

  const sharedServiceIds = useMemo(
    () => new Set(services.filter((s) => s.shared).map((s) => s.id)),
    [services],
  );

  const totalsByPeriod = useMemo(() => {
    const map: Record<string, { charged: number; collected: number; shared: number }> = {};
    for (const period of periods) {
      const shared = Object.values(period.sharedAmountsMinor ?? {}).reduce(
        (sum, amount) => (amount && amount > 0 ? sum + amount : sum),
        0,
      );
      map[period.id] = { charged: 0, collected: 0, shared };
      const periodCharges = byPeriod[period.id] ?? {};
      for (const charge of Object.values(periodCharges)) {
        for (const [serviceId, amount] of Object.entries(charge.amountsMinor ?? {})) {
          if (sharedServiceIds.has(serviceId)) continue;
          map[period.id].charged += amount || 0;
        }
      }
    }
    for (const payment of payments) {
      if (sharedServiceIds.has(payment.serviceId)) continue;
      if (!map[payment.periodId]) continue;
      map[payment.periodId].collected += payment.amountMinor;
    }
    return map;
  }, [periods, byPeriod, payments, sharedServiceIds]);

  const handleCreate = async () => {
    if (!month) return;
    if (byId.has(month)) {
      setFormError(t('periods.exists', { period: periodLabel(month, lang) }));
      return;
    }
    try {
      setSaving(true);
      setFormError(null);
      await createPeriod(month, notes.trim());
      setOpen(false);
      setNotes('');
      navigate(`/periods/${month}`);
    } catch (err) {
      setFormError(t(errorKey(err)));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!toDelete) return;
    try {
      setDeleting(true);
      setNotice(null);
      await deletePeriod(toDelete.id);
      setToDelete(null);
    } catch (err) {
      setToDelete(null);
      setNotice({ tone: 'error', text: t(errorKey(err)) });
    } finally {
      setDeleting(false);
    }
  };

  if (loading && periods.length === 0) return <LoadingBlock />;
  if (error) return <ErrorBlock error={error} />;

  return (
    <>
      <PageHeader
        title={t('periods.title')}
        subtitle={t('periods.subtitle')}
        actions={
          <Button icon="plus" onClick={() => setOpen(true)}>
            {t('periods.new')}
          </Button>
        }
      />

      {notice ? (
        <Banner tone={notice.tone === 'success' ? 'success' : 'error'} className="mb-4">
          {notice.text}
        </Banner>
      ) : null}

      <div className="card overflow-hidden">
        {periods.length === 0 ? (
          <EmptyState
            icon="calendar"
            title={t('periods.empty')}
            action={
              <Button icon="plus" onClick={() => setOpen(true)}>
                {t('periods.new')}
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th className="text-start">{t('periods.month')}</th>
                  <th className="text-start">{t('periods.status')}</th>
                  <th className="text-end">
                    {t('periods.collection')} / {t('periods.charged')}
                  </th>
                  <th className="text-end">{t('shared.title')}</th>
                  <th className="w-40 text-start">{t('dashboard.collectionRate')}</th>
                  <th className="w-24" />
                </tr>
              </thead>
              {periodsByYear.map(([year, yearPeriods]) => (
                <tbody key={year} aria-label={String(year)}>
                  <tr>
                    <th
                      colSpan={6}
                      scope="rowgroup"
                      className="border-y border-slate-200 bg-slate-50 px-4 py-2 text-start text-sm font-semibold text-slate-700"
                    >
                      <h2 className="tnum">{year}</h2>
                    </th>
                  </tr>
                  {yearPeriods.map((period) => {
                    const totals = totalsByPeriod[period.id];
                    const rate = totals ? percent(totals.collected, totals.charged) : 0;
                    return (
                      <tr key={period.id}>
                        <td>
                          <Link
                            to={`/periods/${period.id}`}
                            className="font-medium text-slate-800 hover:text-brand-700"
                          >
                            {periodLabel(period.id, lang)}
                          </Link>
                          {period.notes ? (
                            <p className="max-w-xs truncate text-xs text-slate-400">{period.notes}</p>
                          ) : null}
                        </td>
                        <td>
                          <PeriodStatusBadge status={period.status} />
                        </td>
                        <td className="tnum text-end">
                          {totals ? (
                            <div className="inline-flex flex-col items-end">
                              <span className="font-medium text-emerald-700">
                                {formatMoney(totals.collected, settings.currency, lang)}
                              </span>
                              <span className="text-xs text-slate-500">
                                {t('common.of')} {formatMoney(totals.charged, settings.currency, lang)}
                              </span>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td
                          className={cn(
                            'tnum text-end',
                            totals && totals.shared > 0 ? 'font-medium text-amber-700' : 'text-slate-400',
                          )}
                        >
                          {totals && totals.shared > 0
                            ? formatMoney(totals.shared, settings.currency, lang)
                            : '—'}
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
                              <div
                                className={cn(
                                  'h-full rounded-full',
                                  rate >= 100 ? 'bg-emerald-500' : 'bg-brand-500',
                                )}
                                style={{ width: `${Math.min(100, rate)}%` }}
                              />
                            </div>
                            <span className="tnum text-xs text-slate-500">{rate}%</span>
                          </div>
                        </td>
                        <td>
                          <div className="flex items-center justify-end gap-1">
                            <Link
                              to={`/periods/${period.id}`}
                              className={buttonClass('ghost', 'sm', 'px-2')}
                              title={t('periods.view')}
                            >
                              <Icon name="arrow-right" className="h-4 w-4 rtl:rotate-180" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => setToDelete(period)}
                              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                              title={t('periods.deleteMonth')}
                            >
                              <Icon name="trash" className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('periods.new')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={saving}>
              {t('action.cancel')}
            </Button>
            <Button onClick={handleCreate} loading={saving} icon="plus">
              {t('action.add')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {formError ? <Banner tone="error">{formError}</Banner> : null}
          <Field label={t('periods.month')} htmlFor="period-month" required>
            <TextInput
              id="period-month"
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            />
          </Field>
          <Field label={t('periods.notes')} htmlFor="period-notes">
            <TextInput
              id="period-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={t('common.optional')}
            />
          </Field>
          <p className="text-xs text-slate-500">{t('billing.cellHint')}</p>
        </div>
      </Modal>

      <ConfirmDialog
        open={toDelete !== null}
        title={t('periods.deleteMonth')}
        message={
          toDelete
            ? `${periodLabel(toDelete.id, lang)} — ${t('common.confirmDelete')}?`
            : ''
        }
        confirmLabel={t('action.delete')}
        destructive
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setToDelete(null)}
      />
    </>
  );
}
