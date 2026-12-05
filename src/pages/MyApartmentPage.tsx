import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApartment } from '@/hooks/useApartment';
import { useApartmentCharges } from '@/hooks/useApartmentCharges';
import { useBuildingPaymentStatuses } from '@/hooks/useBuildingPaymentStatuses';
import { usePaymentsForApartment } from '@/hooks/usePayments';
import { usePeriods } from '@/hooks/usePeriods';
import { useServices } from '@/hooks/useServices';
import { useTreasurySummary } from '@/hooks/useTreasurySummary';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/I18nContext';
import { useSettings } from '@/context/SettingsContext';
import { paymentStatus, selectApartmentBilling, serviceName } from '@/lib/billing';
import { formatAmount, formatMoney, percent } from '@/lib/money';
import { comparePeriodsDesc, currentPeriodId, formatDate, periodLabel } from '@/lib/period';
import { errorKey } from '@/lib/errors';
import { cn } from '@/lib/cn';
import { BuildingPaymentStatusesCard } from '@/components/billing/BuildingPaymentStatusesCard';
import {
  BuildingSharedExpensesCard,
  selectBuildingSharedExpenses,
} from '@/components/billing/BuildingSharedExpensesCard';
import { ALL_PERIODS, PeriodNav } from '@/components/billing/PeriodNav';
import { PaymentStatusBadge, PeriodStatusBadge } from '@/components/billing/StatusBadge';
import { AvailableBalanceView } from '@/components/treasury/AvailableBalanceCard';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonClass } from '@/components/ui/Button';
import { Banner, EmptyState, LoadingBlock } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { PageHeader, SectionCard } from '@/components/ui/Page';

export function MyApartmentPage() {
  const { t, lang } = useI18n();
  const { settings } = useSettings();
  const { profile } = useAuth();
  const canViewTotalBalance = profile?.privileges?.viewTotalBalance === true;
  const canViewAllPaymentStatuses = profile?.privileges?.viewAllPaymentStatuses === true;
  const { summary: treasurySummary, error: treasuryError } =
    useTreasurySummary(canViewTotalBalance);
  const { data: paymentStatuses, error: paymentStatusesError } =
    useBuildingPaymentStatuses(canViewAllPaymentStatuses);
  const [params, setParams] = useSearchParams();

  const apartmentId = profile?.apartmentId ?? null;
  const { apartment, loading: apartmentLoading } = useApartment(apartmentId);
  const { periods, byId } = usePeriods();
  const { services } = useServices();
  const { amountsByPeriod, loading: chargesLoading } = useApartmentCharges(apartmentId);
  const { payments } = usePaymentsForApartment(apartmentId);

  const sharedServiceIds = useMemo(
    () => new Set(services.filter((s) => s.shared).map((s) => s.id)),
    [services],
  );
  const serviceById = useMemo(
    () => new Map(services.map((service) => [service.id, service])),
    [services],
  );
  const visiblePayments = useMemo(
    () => payments.filter((payment) => !sharedServiceIds.has(payment.serviceId)),
    [payments, sharedServiceIds],
  );

  const requested = params.get('m') ?? '';
  const periodId =
    requested === ALL_PERIODS || byId.has(requested)
      ? requested
      : (periods[0]?.id ?? currentPeriodId());
  const isAll = periodId === ALL_PERIODS;

  const { amounts: selectedAmounts, payments: selectedPayments } = useMemo(
    () =>
      selectApartmentBilling({
        amountsByPeriod,
        payments: visiblePayments,
        periodId: isAll ? null : periodId,
      }),
    [amountsByPeriod, visiblePayments, periodId, isAll],
  );

  const rows = useMemo(() => {
    const paidByService = new Map<string, number>();
    for (const payment of selectedPayments) {
      paidByService.set(
        payment.serviceId,
        (paidByService.get(payment.serviceId) ?? 0) + payment.amountMinor,
      );
    }

    return services
      .filter((service) => !service.shared)
      .map((service) => {
        const charged = selectedAmounts[service.id] ?? 0;
        const paid = paidByService.get(service.id) ?? 0;
        return { service, charged, paid, outstanding: charged - paid };
      })
      .filter((row) => row.charged > 0 || row.paid > 0);
  }, [services, selectedAmounts, selectedPayments]);

  const totals = rows.reduce(
    (acc, row) => ({
      charged: acc.charged + row.charged,
      paid: acc.paid + row.paid,
      outstanding: acc.outstanding + row.outstanding,
    }),
    { charged: 0, paid: 0, outstanding: 0 },
  );

  const history = useMemo(() => {
    const ids = new Set<string>(periods.map((period) => period.id));
    Object.keys(amountsByPeriod).forEach((id) => ids.add(id));
    visiblePayments.forEach((payment) => ids.add(payment.periodId));
    return Array.from(ids)
      .sort(comparePeriodsDesc)
      .map((id) => {
        const charged = Object.entries(amountsByPeriod[id] ?? {}).reduce(
          (sum, [serviceId, amount]) =>
            sharedServiceIds.has(serviceId) ? sum : sum + (amount || 0),
          0,
        );
        const paid = visiblePayments
          .filter((payment) => payment.periodId === id)
          .reduce((sum, payment) => sum + payment.amountMinor, 0);
        return { id, charged, paid, outstanding: charged - paid };
      })
      .filter((row) => row.charged > 0 || row.paid > 0);
  }, [periods, amountsByPeriod, visiblePayments, sharedServiceIds]);

  const otherUnpaid = useMemo(() => {
    if (isAll) return { amountMinor: 0, count: 0 };
    let amountMinor = 0;
    let count = 0;
    for (const row of history) {
      if (row.id !== periodId && row.outstanding > 0) {
        amountMinor += row.outstanding;
        count += 1;
      }
    }
    return { amountMinor, count };
  }, [history, isAll, periodId]);

  const sharedExpenses = useMemo(
    () => selectBuildingSharedExpenses(periods, services, isAll ? null : periodId, lang),
    [periods, services, isAll, periodId, lang],
  );

  if (!apartmentId) {
    return (
      <div className="card">
        <EmptyState icon="home" title={t('my.noApartment')} description={t('auth.noProfile')} />
      </div>
    );
  }

  if ((apartmentLoading || chargesLoading) && !apartment) return <LoadingBlock />;

  const overallStatus = paymentStatus(totals.charged, totals.paid);
  const paidPercent = totals.charged > 0 ? Math.min(100, percent(totals.paid, totals.charged)) : 0;
  const apartmentMeta = [
    apartment?.floor ? `${t('apartments.floor')} ${apartment.floor}` : '',
    apartment?.number ? `#${apartment.number}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const selectedPeriod = isAll ? undefined : byId.get(periodId);
  const selectedPeriodNote = selectedPeriod?.notes.trim() ?? '';
  const hasSharedExpenses = sharedExpenses.rows.length > 0 || sharedExpenses.notes.length > 0;

  const hasBuildingContent =
    Boolean(treasuryError) ||
    Boolean(paymentStatusesError) ||
    hasSharedExpenses ||
    (canViewTotalBalance && Boolean(treasurySummary)) ||
    (canViewAllPaymentStatuses && Boolean(paymentStatuses));

  const heroCard = (
    <div className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t('my.balance')}
            </p>
            <PaymentStatusBadge status={overallStatus} />
          </div>
          <p
            className={cn(
              'tnum mt-2 text-2xl font-semibold tracking-tight sm:text-3xl',
              totals.outstanding > 0 ? 'text-rose-600' : 'text-slate-900',
            )}
          >
            {formatMoney(totals.outstanding, settings.currency, lang)}
          </p>
          {totals.outstanding <= 0 && totals.charged > 0 ? (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <Icon name="check" className="h-4 w-4" />
              {t(otherUnpaid.amountMinor > 0 ? 'my.settledThisMonth' : 'my.settled')}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-6 text-sm">
          <div>
            <p className="text-xs text-slate-500">{t('my.charged')}</p>
            <p className="tnum mt-0.5 font-semibold text-slate-800">
              {formatMoney(totals.charged, settings.currency, lang)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">{t('my.paid')}</p>
            <p className="tnum mt-0.5 font-semibold text-emerald-700">
              {formatMoney(totals.paid, settings.currency, lang)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">{t('payments.title')}</p>
            <p className="tnum mt-0.5 font-semibold text-slate-800">{selectedPayments.length}</p>
          </div>
        </div>
      </div>

      {totals.charged > 0 ? (
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-200">
          <div
            className={cn(
              'h-full rounded-full transition-all',
              totals.outstanding <= 0 ? 'bg-emerald-500' : 'bg-brand-500',
            )}
            style={{ width: `${paidPercent}%` }}
          />
        </div>
      ) : null}

      {otherUnpaid.amountMinor > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span className="flex items-center gap-2">
            <Icon name="alert" className="h-4 w-4 shrink-0 text-amber-600" />
            {t('my.otherMonthsUnpaid', {
              amount: formatMoney(otherUnpaid.amountMinor, settings.currency, lang),
              count: otherUnpaid.count,
            })}
          </span>
          <Button variant="ghost" size="sm" onClick={() => setParams({ m: ALL_PERIODS })}>
            {t('my.viewAllTime')}
          </Button>
        </div>
      ) : null}
    </div>
  );

  const breakdownCard = (
    <SectionCard title={t(isAll ? 'my.servicesAll' : 'my.services')} collapsible noPadding>
      {rows.length === 0 ? (
        <EmptyState icon="receipt" title={t(isAll ? 'my.noChargesAll' : 'dashboard.noCharges')} />
      ) : (
        <div
          role="region"
          aria-label={t(isAll ? 'my.servicesAll' : 'my.services')}
          tabIndex={0}
          className="overflow-x-auto"
        >
          <table className="table-base">
            <thead>
              <tr>
                <th className="text-start">{t('billing.service')}</th>
                <th className="text-end">{t('billing.charged')}</th>
                <th className="text-end">{t('billing.paid')}</th>
                <th className="text-end">{t('billing.outstanding')}</th>
                <th className="text-center">{t('periods.status')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.service.id}>
                  <td className="font-medium text-slate-700">{serviceName(row.service, lang)}</td>
                  <td className="tnum text-end">{formatAmount(row.charged, lang, settings.currency)}</td>
                  <td className="tnum text-end text-emerald-700">{formatAmount(row.paid, lang, settings.currency)}</td>
                  <td
                    className={cn(
                      'tnum text-end',
                      row.outstanding > 0 ? 'text-rose-600' : 'text-slate-400',
                    )}
                  >
                    {formatAmount(row.outstanding, lang, settings.currency)}
                  </td>
                  <td className="text-center">
                    <PaymentStatusBadge status={paymentStatus(row.charged, row.paid)} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="px-3 py-2 text-xs font-semibold uppercase text-slate-500">
                  {t('billing.total')}
                </td>
                <td className="tnum px-3 py-2 text-end font-semibold">
                  {formatAmount(totals.charged, lang, settings.currency)}
                </td>
                <td className="tnum px-3 py-2 text-end font-semibold text-emerald-700">
                  {formatAmount(totals.paid, lang, settings.currency)}
                </td>
                <td className="tnum px-3 py-2 text-end font-semibold">
                  {formatAmount(totals.outstanding, lang, settings.currency)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </SectionCard>
  );

  const receiptsCard = (
    <SectionCard
      title={t(isAll ? 'my.paymentsAll' : 'my.paymentsPeriod')}
      collapsible
      actions={
        selectedPayments.length > 0 ? (
          <Badge tone="neutral">
            {selectedPayments.length} · {formatMoney(totals.paid, settings.currency, lang)}
          </Badge>
        ) : null
      }
      noPadding
    >
      {selectedPayments.length === 0 ? (
        <EmptyState icon="wallet" title={t('payments.none')} />
      ) : (
        <ul className="divide-y divide-slate-100">
          {selectedPayments.map((payment) => {
            const service = serviceById.get(payment.serviceId);
            return (
              <li
                key={payment.id}
                className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-slate-800">
                      {serviceName(service, lang)}
                    </p>
                    <Badge tone={payment.method === 'bank' ? 'info' : 'neutral'}>
                      {t(
                        payment.method === 'bank'
                          ? 'payments.bank'
                          : payment.method === 'other'
                            ? 'payments.other'
                            : 'payments.cash',
                      )}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {formatDate(payment.paidAt, lang)}
                    {isAll ? ` · ${periodLabel(payment.periodId, lang)}` : ''}
                    {payment.note ? ` · ${payment.note}` : ''}
                  </p>
                </div>
                <p className="tnum shrink-0 text-sm font-semibold text-emerald-700">
                  {formatMoney(payment.amountMinor, settings.currency, lang)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );

  const monthsCard = (
    <SectionCard
      title={t('my.monthsTitle')}
      collapsible
      defaultCollapsed
      actions={history.length > 0 ? <Badge tone="neutral">{history.length}</Badge> : null}
      noPadding
    >
      {history.length === 0 ? (
        <EmptyState icon="calendar" title={t('my.noMonths')} />
      ) : (
        <ul className="divide-y divide-slate-100">
          {history.map((row) => {
            const active = !isAll && row.id === periodId;
            return (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => setParams({ m: row.id })}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-slate-50 sm:px-5',
                    active && 'bg-brand-50/40',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-slate-800">
                        {periodLabel(row.id, lang)}
                      </span>
                      <PaymentStatusBadge status={paymentStatus(row.charged, row.paid)} />
                    </div>
                    <p className="tnum mt-1 text-xs text-slate-500">
                      {t('billing.charged')}: {formatAmount(row.charged, lang, settings.currency)} ·{' '}
                      {t('billing.paid')}: {formatAmount(row.paid, lang, settings.currency)}
                    </p>
                  </div>
                  <div className="shrink-0 text-end">
                    <p
                      className={cn(
                        'tnum text-sm font-semibold',
                        row.outstanding > 0 ? 'text-rose-600' : 'text-slate-400',
                      )}
                    >
                      {row.outstanding === 0
                        ? '—'
                        : formatAmount(row.outstanding, lang, settings.currency)}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );

  return (
    <>
      <PageHeader
        title={apartment?.name ?? t('my.title')}
        subtitle={[
          apartmentMeta,
          isAll ? t('my.subtitleAll') : t('my.subtitle', { period: periodLabel(periodId, lang) }),
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            {selectedPeriod ? <PeriodStatusBadge status={selectedPeriod.status} /> : null}
            <PeriodNav
              periodId={periodId}
              periods={periods}
              includeAll
              allLabel={t('common.allTime')}
              onChange={(next) => setParams({ m: next })}
            />
            <Link to={`/my/print?m=${periodId}`} className={buttonClass('secondary', 'md')}>
              <Icon name="printer" className="h-4 w-4" />
              {t('common.printStatement')}
            </Link>
          </>
        }
      />

      {selectedPeriodNote ? (
        <Banner tone="info" className="mb-4">
          <span className="font-medium">{t('periods.notes')}:</span>{' '}
          <span className="whitespace-pre-line">{selectedPeriodNote}</span>
        </Banner>
      ) : null}

      {hasBuildingContent ? (
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          {/* Left column: Resident account status, breakdown, receipts, and monthly summary */}
          <div className="min-w-0 space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t('my.title')}
            </h2>
            {heroCard}
            {breakdownCard}
            {receiptsCard}
            {monthsCard}
          </div>

          {/* Right column: Building overview (privileged sections) */}
          <section aria-label={t('my.buildingOverview')} className="min-w-0 space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t('my.buildingOverview')}
            </h2>

            {treasuryError ? (
              <Banner tone="error">{t(errorKey(treasuryError))}</Banner>
            ) : null}
            {paymentStatusesError ? (
              <Banner tone="error">{t(errorKey(paymentStatusesError))}</Banner>
            ) : null}

            {canViewTotalBalance && treasurySummary ? (
              <AvailableBalanceView summary={treasurySummary} />
            ) : null}

            {hasSharedExpenses ? (
              <BuildingSharedExpensesCard
                data={sharedExpenses}
                periodId={isAll ? null : periodId}
              />
            ) : null}

            {canViewAllPaymentStatuses && paymentStatuses ? (
              <BuildingPaymentStatusesCard
                data={paymentStatuses}
                periodId={isAll ? null : periodId}
                currentApartmentId={apartmentId}
              />
            ) : null}
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          {heroCard}
          <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
            <div className="min-w-0 space-y-4 lg:col-span-2">
              {breakdownCard}
              {receiptsCard}
            </div>
            <div className="min-w-0 space-y-4">
              {monthsCard}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
