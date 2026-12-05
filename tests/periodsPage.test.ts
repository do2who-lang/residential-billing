import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type Lang, type TranslationKey } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import { parsePeriodId, periodLabel, recentPeriodIds } from '@/lib/period';
import type { Charge, Payment, Period, Service } from '@/types/models';

const state = vi.hoisted(() => ({
  lang: 'en' as Lang,
  periods: [] as Period[],
  byPeriod: {} as Record<string, Record<string, Charge>>,
  payments: [] as Payment[],
  services: [] as Service[],
}));

vi.mock('@/hooks/usePeriods', () => ({
  usePeriods: () => ({
    periods: state.periods,
    byId: new Map(state.periods.map((period) => [period.id, period])),
    loading: false,
    error: null,
  }),
}));
vi.mock('@/hooks/useCharges', () => ({
  useAllCharges: () => ({ byPeriod: state.byPeriod, loading: false, error: null }),
}));
vi.mock('@/hooks/usePayments', () => ({
  useAllPayments: () => ({ payments: state.payments, loading: false, error: null }),
}));
vi.mock('@/hooks/useServices', () => ({
  useServices: () => ({ services: state.services, loading: false, error: null }),
}));
vi.mock('@/context/SettingsContext', () => ({
  useSettings: () => ({ settings: { currency: 'JOD' } }),
}));
vi.mock('@/context/I18nContext', () => ({
  useI18n: () => ({
    lang: state.lang,
    t: (key: TranslationKey, vars?: Record<string, string | number>) =>
      translate(state.lang, key, vars),
  }),
}));
vi.mock('@/api/periods', () => ({
  createPeriod: vi.fn(),
  deletePeriod: vi.fn(),
}));

import { PeriodsPage } from '@/pages/PeriodsPage';

function makePeriod(id: string): Period {
  return {
    id,
    ...parsePeriodId(id),
    status: 'open',
    notes: '',
    sharedAmountsMinor: {},
    sharedNote: '',
    createdAt: null,
    closedAt: null,
  };
}

function renderPage() {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/periods'] },
      createElement(PeriodsPage),
    ),
  );
}

function yearGroup(markup: string, year: number) {
  return markup.match(new RegExp(`<tbody aria-label="${year}">[\\s\\S]*?</tbody>`))?.[0] ?? '';
}

beforeEach(() => {
  state.lang = 'en';
  state.periods = ['2027-01', '2026-12', '2026-01', '2024-12'].map(makePeriod);
  state.services = [
    {
      id: 'water',
      nameEn: 'Water',
      nameAr: 'ماء',
      archived: false,
      order: 0,
      shared: false,
      createdAt: null,
    },
  ];
  state.byPeriod = {
    '2026-12': {
      'apt-1': { id: 'apt-1', apartmentId: 'apt-1', amountsMinor: { water: 10000 } },
    },
  };
  state.payments = [
    {
      id: 'pay-1',
      periodId: '2026-12',
      apartmentId: 'apt-1',
      serviceId: 'water',
      amountMinor: 5000,
      paidAt: null,
      method: 'cash',
      note: '',
      recordedBy: 'admin',
      createdAt: null,
    },
  ];
});

describe('monthly billing year groups', () => {
  it('shows one labeled group per year, newest first, without empty years', () => {
    const markup = renderPage();

    expect([...markup.matchAll(/<tbody aria-label="(\d+)">/g)].map((match) => match[1]))
      .toEqual(['2027', '2026', '2024']);
    expect(markup.match(/scope="rowgroup"/g)).toHaveLength(3);
    expect(markup.match(/<h2 class="tnum">2026<\/h2>/g)).toHaveLength(1);
    expect(markup).not.toContain('aria-label="2025"');
  });

  it('keeps every month in its own year in descending order', () => {
    const markup = renderPage();
    const group = yearGroup(markup, 2026);

    expect(group.indexOf('December 2026')).toBeLessThan(group.indexOf('January 2026'));
    expect(group).not.toContain('2027-01');
    expect(group).not.toContain('2024-12');
    for (const period of state.periods) {
      expect(yearGroup(markup, period.year)).toContain(`href="/periods/${period.id}"`);
    }
  });

  it.each(['en', 'ar'] as const)('preserves %s amounts, status, notes, and actions', (lang) => {
    state.lang = lang;
    state.periods[1].notes = 'December maintenance';
    const markup = renderPage();
    const group = yearGroup(markup, 2026);

    expect(markup).toContain(
      `${translate(lang, 'periods.collection')} / ${translate(lang, 'periods.charged')}`,
    );
    expect(group).toContain('colSpan="6"');
    expect(group).toContain(periodLabel('2026-12', lang));
    expect(group).toContain(
      `${formatMoney(5000, 'JOD', lang)}</span><span class="text-xs text-slate-500">${translate(lang, 'common.of')} ${formatMoney(10000, 'JOD', lang)}</span>`,
    );
    expect(group).toContain('50%');
    expect(group).toContain(translate(lang, 'periods.open'));
    expect(group).toContain('December maintenance');
    expect(group).toContain(`title="${translate(lang, 'periods.view')}"`);
    expect(group).toContain(`title="${translate(lang, 'periods.deleteMonth')}"`);
    expect(markup).toContain(translate(lang, 'periods.new'));
  });

  it.each(['en', 'ar'] as const)('shows %s shared expenses column totals and em-dash when unset', (lang) => {
    state.lang = lang;
    state.periods[1].sharedAmountsMinor = { generator: 7500, elevator: 2500 };
    const markup = renderPage();
    const group2026 = yearGroup(markup, 2026);
    const rows = group2026.split('<tr>');
    const decRow = rows.find((row) => row.includes('2026-12')) ?? '';
    const janRow = rows.find((row) => row.includes('2026-01')) ?? '';

    expect(markup).toContain(translate(lang, 'shared.title'));
    expect(decRow).toContain(formatMoney(10000, 'JOD', lang));
    expect(decRow).toContain('text-amber-700');
    expect(janRow).not.toContain('text-amber-700');
    expect(janRow).toContain('>—<');
  });

  it('includes older years and their totals even when there are more than 24 months', () => {
    state.periods = recentPeriodIds(30, '2027-06').reverse().map(makePeriod);
    state.byPeriod = {
      '2025-01': {
        'apt-1': { id: 'apt-1', apartmentId: 'apt-1', amountsMinor: { water: 8000 } },
      },
    };
    state.payments = [
      {
        id: 'pay-old',
        periodId: '2025-01',
        apartmentId: 'apt-1',
        serviceId: 'water',
        amountMinor: 4000,
        paidAt: null,
        method: 'cash',
        note: '',
        recordedBy: 'admin',
        createdAt: null,
      },
    ];
    const markup = renderPage();

    expect(markup.match(/<tbody /g)).toHaveLength(3);
    expect(markup.match(/title="Delete month"/g)).toHaveLength(30);
    const group2025 = yearGroup(markup, 2025);
    expect(group2025).toContain('href="/periods/2025-01"');
    expect(group2025).toContain(formatMoney(8000, 'JOD', 'en'));
    expect(group2025).toContain(formatMoney(4000, 'JOD', 'en'));
    expect(group2025).toContain('50%');
  });

  it('preserves the empty state without rendering year groups', () => {
    state.periods = [];
    const markup = renderPage();

    expect(markup).toContain(translate('en', 'periods.empty'));
    expect(markup).not.toContain('<tbody');
    expect(markup).not.toContain('<table');
  });
});
