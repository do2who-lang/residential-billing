import { useI18n } from '@/context/I18nContext';
import { useSettings } from '@/context/SettingsContext';
import { serviceName } from '@/lib/billing';
import type { Lang } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import { comparePeriodsDesc, periodLabel } from '@/lib/period';
import { Badge } from '@/components/ui/Badge';
import { SectionCard } from '@/components/ui/Page';
import type { Period, Service } from '@/types/models';

export interface BuildingSharedExpenseRow {
  id: string;
  name: string;
  amountMinor: number;
}

export interface BuildingSharedExpenseNote {
  periodId: string;
  text: string;
}

export interface BuildingSharedExpensesSummary {
  rows: BuildingSharedExpenseRow[];
  totalMinor: number;
  notes: BuildingSharedExpenseNote[];
}

/**
 * Aggregates building-wide shared expenses and notes for either a single
 * billing period or all recorded periods.
 */
export function selectBuildingSharedExpenses(
  periods: Period[],
  services: Service[],
  periodId: string | null,
  lang: Lang,
): BuildingSharedExpensesSummary {
  const scopedPeriods =
    periodId !== null
      ? (() => {
          const match = periods.find((period) => period.id === periodId);
          return match ? [match] : [];
        })()
      : [...periods].sort((a, b) => comparePeriodsDesc(a.id, b.id));

  const totalsByService = new Map<string, number>();
  const notes: BuildingSharedExpenseNote[] = [];

  for (const period of scopedPeriods) {
    for (const [serviceId, amount] of Object.entries(period.sharedAmountsMinor ?? {})) {
      if (!amount || amount <= 0) continue;
      totalsByService.set(serviceId, (totalsByService.get(serviceId) ?? 0) + amount);
    }

    const noteText = (period.sharedNote ?? '').trim();
    if (noteText) {
      notes.push({ periodId: period.id, text: noteText });
    }
  }

  const serviceById = new Map(services.map((service) => [service.id, service]));
  const rows: BuildingSharedExpenseRow[] = Array.from(totalsByService.entries())
    .sort(([aId, aAmount], [bId, bAmount]) => {
      const aOrder = serviceById.get(aId)?.order ?? Number.MAX_SAFE_INTEGER;
      const bOrder = serviceById.get(bId)?.order ?? Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
      if (aAmount !== bAmount) return bAmount - aAmount;
      return aId < bId ? -1 : aId > bId ? 1 : 0;
    })
    .map(([id, amountMinor]) => {
      const service = serviceById.get(id);
      return {
        id,
        name: service ? serviceName(service, lang) : id,
        amountMinor,
      };
    });

  const totalMinor = rows.reduce((sum, row) => sum + row.amountMinor, 0);
  return { rows, totalMinor, notes };
}

interface BuildingSharedExpensesCardProps {
  data: BuildingSharedExpensesSummary;
  periodId: string | null;
  className?: string;
}

/** Read-only building shared expenses breakdown shown in the resident building overview. */
export function BuildingSharedExpensesCard({
  data,
  periodId,
  className,
}: BuildingSharedExpensesCardProps) {
  const { t, lang } = useI18n();
  const { settings } = useSettings();

  if (data.rows.length === 0 && data.notes.length === 0) return null;

  return (
    <SectionCard
      title={t('shared.title')}
      collapsible
      description={
        periodId === null
          ? t('my.sharedExpensesSubtitleAll')
          : t('my.sharedExpensesSubtitle', { period: periodLabel(periodId, lang) })
      }
      actions={
        data.totalMinor > 0 ? (
          <Badge tone="warning">{formatMoney(data.totalMinor, settings.currency, lang)}</Badge>
        ) : null
      }
      className={className}
      noPadding
    >
      {data.rows.length > 0 ? (
        <ul className="divide-y divide-slate-100">
          {data.rows.map((row) => (
            <li
              key={row.id}
              className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
            >
              <span className="min-w-0 truncate text-sm font-medium text-slate-800">
                {row.name}
              </span>
              <span className="tnum shrink-0 text-sm font-semibold text-amber-700">
                {formatMoney(row.amountMinor, settings.currency, lang)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {data.notes.length > 0 ? (
        <div
          className={
            data.rows.length > 0
              ? 'border-t border-slate-100 px-4 py-3 sm:px-5'
              : 'px-4 py-3 sm:px-5'
          }
        >
          <p className="text-xs font-semibold text-slate-700">{t('shared.comments')}</p>
          {periodId !== null ? (
            <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">
              {data.notes[0].text}
            </p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {data.notes.map((entry) => (
                <li key={entry.periodId} className="text-xs leading-relaxed text-slate-600">
                  <span className="font-medium text-slate-700">
                    {periodLabel(entry.periodId, lang)}:
                  </span>{' '}
                  <span className="whitespace-pre-line">{entry.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <p className="border-t border-slate-100 px-4 py-2.5 text-[11px] text-slate-500 sm:px-5">
        {t('my.sharedExpensesFootNote')}
      </p>
    </SectionCard>
  );
}
