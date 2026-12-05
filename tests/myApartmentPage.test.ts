import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type Lang, type TranslationKey } from '@/lib/i18n';
import type { Apartment, Payment, Period, Service } from '@/types/models';
import type { BuildingPaymentStatuses } from '@/lib/paymentStatuses';
import type { TreasurySummary } from '@/lib/treasury';

const state = vi.hoisted(() => ({
  lang: 'en' as Lang,
  periods: [] as Period[],
  amountsByPeriod: {} as Record<string, Record<string, number>>,
  payments: [] as Payment[],
  canViewTotalBalance: false,
  treasurySummary: null as TreasurySummary | null,
  canViewAllPaymentStatuses: false,
  paymentStatuses: null as BuildingPaymentStatuses | null,
}));

const apartment: Apartment = {
  id: '1',
  name: 'Apartment 1',
  floor: '1',
  number: '1',
  ownerName: '',
  phone: '',
  email: '',
  archived: false,
  order: 0,
  createdAt: null,
};

const services: Service[] = [
  ...['water', 'old', 'legacy', 'unused'].map((id, order) => ({
    id,
    nameEn: id,
    nameAr: id,
    archived: id !== 'water',
    shared: false,
    order,
    createdAt: null,
  })),
  {
    id: 'generator',
    nameEn: 'Generator',
    nameAr: 'مولد',
    archived: false,
    shared: true,
    order: 4,
    createdAt: null,
  },
];

vi.mock('@/hooks/useApartment', () => ({
  useApartment: () => ({ apartment, loading: false }),
}));
vi.mock('@/hooks/useApartmentCharges', () => ({
  useApartmentCharges: () => ({ amountsByPeriod: state.amountsByPeriod, loading: false }),
}));
vi.mock('@/hooks/usePayments', () => ({
  usePaymentsForApartment: () => ({ payments: state.payments }),
  usePaymentsForPeriod: () => ({ payments: [] }),
}));
vi.mock('@/hooks/useTreasurySummary', () => ({
  useTreasurySummary: () => ({
    summary: state.canViewTotalBalance ? state.treasurySummary : null,
    error: null,
  }),
}));
vi.mock('@/hooks/useBuildingPaymentStatuses', () => ({
  useBuildingPaymentStatuses: () => ({
    data: state.canViewAllPaymentStatuses ? state.paymentStatuses : null,
    loading: false,
    error: null,
  }),
}));
vi.mock('@/hooks/usePeriods', () => ({
  usePeriods: () => ({
    periods: state.periods,
    byId: new Map(state.periods.map((period) => [period.id, period])),
  }),
}));
vi.mock('@/hooks/useServices', () => ({ useServices: () => ({ services }) }));
vi.mock('@/hooks/useApartments', () => ({ useApartments: () => ({ apartments: [] }) }));
vi.mock('@/hooks/useCharges', () => ({ useCharges: () => ({ charges: {}, loading: false }) }));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    profile: {
      apartmentId: '1',
      privileges: {
        viewTotalBalance: state.canViewTotalBalance,
        viewAllPaymentStatuses: state.canViewAllPaymentStatuses,
      },
    },
  }),
}));
vi.mock('@/context/SettingsContext', () => ({
  useSettings: () => ({ settings: { name: 'Building', address: '', currency: 'JOD' } }),
}));
vi.mock('@/context/I18nContext', () => ({
  useI18n: () => ({
    lang: state.lang,
    t: (key: TranslationKey, vars?: Record<string, string | number>) =>
      translate(state.lang, key, vars),
  }),
}));

import { MyApartmentPage } from '@/pages/MyApartmentPage';
import { PrintApartmentPage } from '@/pages/PrintPages';

function renderPage(path: string, page: ReactElement) {
  return renderToStaticMarkup(
    createElement(MemoryRouter, { initialEntries: [path] }, page),
  );
}

function tableTotals(markup: string) {
  return markup.match(/<tfoot>[\s\S]*?<\/tfoot>/)?.[0] ?? '';
}

beforeEach(() => {
  state.lang = 'en';
  state.canViewTotalBalance = false;
  state.canViewAllPaymentStatuses = false;
  state.paymentStatuses = {
    apartments: [
      { id: '1', name: 'Apartment 1', floor: '1', number: '1', order: 0 },
      { id: '2', name: 'Apartment 2', floor: '1', number: '2', order: 1 },
      { id: '3', name: 'Apartment 3', floor: '2', number: '3', order: 2 },
    ],
    all: {
      '1': { status: 'partial', chargedMinor: 6500, paidMinor: 1300, outstandingMinor: 5200 },
      '2': { status: 'paid', chargedMinor: 4000, paidMinor: 4000, outstandingMinor: 0 },
      '3': { status: 'unpaid', chargedMinor: 2000, paidMinor: 0, outstandingMinor: 2000 },
    },
    byPeriod: {
      '2026-02': {
        '1': { status: 'partial', chargedMinor: 2000, paidMinor: 700, outstandingMinor: 1300 },
        '2': { status: 'paid', chargedMinor: 2000, paidMinor: 2000, outstandingMinor: 0 },
        '3': { status: 'unpaid', chargedMinor: 2500, paidMinor: 0, outstandingMinor: 2500 },
      },
      '2026-01': {
        '1': { status: 'paid', chargedMinor: 1500, paidMinor: 1500, outstandingMinor: 0 },
        '2': { status: 'paid', chargedMinor: 2000, paidMinor: 2000, outstandingMinor: 0 },
        '3': { status: 'none', chargedMinor: 0, paidMinor: 0, outstandingMinor: 0 },
      },
    },
  };
  state.treasurySummary = {
    availableMinor: 12345,
    countedMinor: 10000,
    countedAt: new Date(2026, 0, 15),
    collectedSinceMinor: 3345,
    paymentCount: 2,
    spentMinor: 1000,
    expenseCount: 1,
    unset: false,
  };
  state.periods = [2, 1].map((month) => ({
    id: `2026-0${month}`,
    year: 2026,
    month,
    status: 'open',
    notes: '',
    sharedAmountsMinor: {},
    sharedNote: '',
    createdAt: null,
    closedAt: null,
  }));
  state.amountsByPeriod = {
    '2026-02': { water: 2000 },
    '2026-01': { water: 1000, old: 500 },
    '2025-12': { water: 3000 },
  };
  state.payments = [
    { periodId: '2026-01', serviceId: 'water', amountMinor: 500 },
    { periodId: '2026-02', serviceId: 'water', amountMinor: 700 },
    { periodId: '2025-11', serviceId: 'legacy', amountMinor: 100 },
  ].map((payment, index) => ({
    ...payment,
    id: `payment-${index}`,
    apartmentId: '1',
    paidAt: null,
    method: 'cash',
    note: '',
    recordedBy: 'admin',
    createdAt: null,
  }));
});

describe('resident dashboard period filter', () => {
  it('shows the building balance only when the resident has the privilege', () => {
    const hiddenMarkup = renderPage('/my', createElement(MyApartmentPage));
    expect(hiddenMarkup).not.toContain('Available balance');

    state.canViewTotalBalance = true;
    const visibleMarkup = renderPage('/my', createElement(MyApartmentPage));
    expect(visibleMarkup).toContain('Available balance');
    expect(visibleMarkup).toContain('12.345');
    expect(visibleMarkup).toContain('counted on 2026-01-15');
    expect(visibleMarkup).toContain('paid out on shared expenses');
    expect(visibleMarkup).not.toContain('Update cash');
  });

  it('shows building payment statuses only when the resident has the privilege', () => {
    const hiddenMarkup = renderPage('/my', createElement(MyApartmentPage));
    expect(hiddenMarkup).not.toContain('Building payment status');
    expect(hiddenMarkup).not.toContain('Apartment 2');

    state.canViewAllPaymentStatuses = true;
    const monthMarkup = renderPage('/my?m=2026-02', createElement(MyApartmentPage));
    expect(monthMarkup).toContain('Building payment status');
    expect(monthMarkup).toContain('Apartment statuses for February 2026.');
    expect(monthMarkup).toContain('1 / 3 settled');
    expect(monthMarkup).toContain('Apartment 2');
    expect(monthMarkup).toContain('Apartment 3');
    expect(monthMarkup).toContain('>you<');
    expect(monthMarkup).toContain('2.500');
    expect(monthMarkup).toContain('1.300');

    const allMarkup = renderPage('/my?m=all', createElement(MyApartmentPage));
    expect(allMarkup).toContain('Apartment statuses across all months.');
    expect(allMarkup).toContain('6.500');
    expect(allMarkup).toContain('4.000');
    expect(allMarkup).toContain('5.200');
  });

  it('places building sections in the right column of a 2-column layout only when building content is shown', () => {
    const residentOnlyMarkup = renderPage('/my?m=2026-02', createElement(MyApartmentPage));
    expect(residentOnlyMarkup).not.toContain('lg:grid-cols-2');
    expect(residentOnlyMarkup).not.toContain('Building overview');

    state.canViewTotalBalance = true;
    state.canViewAllPaymentStatuses = true;
    const twoColumnMarkup = renderPage('/my?m=2026-02', createElement(MyApartmentPage));
    expect(twoColumnMarkup).toContain('lg:grid-cols-2');
    expect(twoColumnMarkup).toContain('aria-label="Building overview"');

    const [residentColumn = '', buildingColumn = ''] = twoColumnMarkup.split(
      'aria-label="Building overview"',
    );
    expect(residentColumn).toContain('Remaining balance');
    expect(residentColumn).toContain('This month in detail');
    expect(residentColumn).toContain('Receipts this month');
    expect(residentColumn).toContain('Monthly summary');
    expect(residentColumn).not.toContain('Available balance');
    expect(residentColumn).not.toContain('Building payment status');

    expect(buildingColumn).toContain('Available balance');
    expect(buildingColumn).toContain('Building payment status');
  });

  it('shows building shared expenses and notes in the right column without altering resident totals', () => {
    state.periods[0].sharedAmountsMinor = { generator: 15000 };
    state.periods[0].sharedNote = 'Diesel refill for February';
    state.periods[1].sharedAmountsMinor = { generator: 5000 };
    state.periods[1].sharedNote = 'January generator service';

    const monthMarkup = renderPage('/my?m=2026-02', createElement(MyApartmentPage));
    const [, buildingColumn = ''] = monthMarkup.split('aria-label="Building overview"');
    expect(buildingColumn).toContain('Shared expenses');
    expect(buildingColumn).toContain('Generator');
    expect(buildingColumn).toContain('15.000');
    expect(buildingColumn).toContain('Diesel refill for February');
    expect(buildingColumn).toContain('Paid from building funds — not charged to your apartment.');
    expect(tableTotals(monthMarkup)).toContain('2.000');

    const allMarkup = renderPage('/my?m=all', createElement(MyApartmentPage));
    const [, allBuildingColumn = ''] = allMarkup.split('aria-label="Building overview"');
    expect(allBuildingColumn).toContain('20.000');
    expect(allBuildingColumn).toContain('February 2026:');
    expect(allBuildingColumn).toContain('Diesel refill for February');
    expect(allBuildingColumn).toContain('January 2026:');
    expect(allBuildingColumn).toContain('January generator service');
  });

  it('shows period status badge and monthly notes for a selected month', () => {
    state.periods[0].status = 'closed';
    state.periods[0].notes = 'Elevator maintenance scheduled on Friday.';

    const monthMarkup = renderPage('/my?m=2026-02', createElement(MyApartmentPage));
    expect(monthMarkup).toContain('>Closed<');
    expect(monthMarkup).toContain('Notes:');
    expect(monthMarkup).toContain('Elevator maintenance scheduled on Friday.');

    const allMarkup = renderPage('/my?m=all', createElement(MyApartmentPage));
    expect(allMarkup).not.toContain('>Closed<');
    expect(allMarkup).not.toContain('Elevator maintenance scheduled on Friday.');
  });

  it('shows month-specific settled copy when other months still have unpaid balances', () => {
    state.payments.push({
      id: 'payment-settle-feb',
      periodId: '2026-02',
      apartmentId: '1',
      serviceId: 'water',
      amountMinor: 1300,
      paidAt: null,
      method: 'cash',
      note: '',
      recordedBy: 'admin',
      createdAt: null,
    });

    const partialHistoryMarkup = renderPage('/my?m=2026-02', createElement(MyApartmentPage));
    expect(partialHistoryMarkup).toContain('This month is settled.');
    expect(partialHistoryMarkup).not.toContain('All settled — thank you.');

    state.amountsByPeriod = { '2026-02': { water: 2000 } };
    const fullySettledMarkup = renderPage('/my?m=2026-02', createElement(MyApartmentPage));
    expect(fullySettledMarkup).toContain('All settled — thank you.');
    expect(fullySettledMarkup).not.toContain('This month is settled.');
  });

  it('scopes receipts to the selected month and omits redundant apartment column', () => {
    const monthMarkup = renderPage('/my?m=2026-02', createElement(MyApartmentPage));
    const receiptsCard = monthMarkup.match(/Receipts this month[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(receiptsCard).toContain('0.700');
    expect(receiptsCard).not.toContain('0.500');
    expect(receiptsCard).not.toContain('legacy');
    expect(receiptsCard).not.toContain('>Apartment<');

    const allMarkup = renderPage('/my?m=all', createElement(MyApartmentPage));
    const allReceiptsCard = allMarkup.match(/All receipts[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(allReceiptsCard).toContain('0.500');
    expect(allReceiptsCard).toContain('legacy');
  });

  it('highlights unpaid balances from other months and collapses active-only monthly summary by default', () => {
    state.periods.push({
      id: '2026-03',
      year: 2026,
      month: 3,
      status: 'open',
      notes: '',
      sharedAmountsMinor: {},
      sharedNote: '',
      createdAt: null,
      closedAt: null,
    });

    state.canViewAllPaymentStatuses = true;
    const monthMarkup = renderPage('/my?m=2026-02', createElement(MyApartmentPage));
    expect(monthMarkup).toContain('You also have JOD');
    expect(monthMarkup).toContain('4.000');
    expect(monthMarkup).toContain('2 other month(s)');
    expect(monthMarkup).toContain('View all time');

    // Bill breakdown, Receipts, and Building payment status start expanded; Monthly summary starts collapsed.
    expect(monthMarkup.match(/aria-expanded="true"/g)).toHaveLength(3);
    expect(monthMarkup.match(/aria-expanded="false"/g)).toHaveLength(1);

    const monthsSection = monthMarkup.match(/<section[^>]*>[\s\S]*?Monthly summary[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(monthsSection).toContain('aria-expanded="false"');
    // 4 active months (2026-02, 2026-01, 2025-12, 2025-11), excluding empty 2026-03.
    expect(monthsSection).toContain('>4<');
    expect(monthsSection).not.toContain('March 2026');
    expect(monthsSection).not.toContain('December 2025');

    const allMarkup = renderPage('/my?m=all', createElement(MyApartmentPage));
    expect(allMarkup).not.toContain('other month(s)');
  });

  it('offers All time while keeping the newest month selected by default', () => {
    const markup = renderPage('/my', createElement(MyApartmentPage));
    expect(markup).toContain('<option value="all">All time</option>');
    expect(markup).toContain(
      '<option value="2026-02" selected="">February 2026</option>',
    );
    expect(tableTotals(markup)).toContain('2.000');
    expect(tableTotals(markup)).toContain('0.700');
    expect(tableTotals(markup)).toContain('1.300');
  });

  it('totals all charges and payments, including months outside the period list', () => {
    const markup = renderPage('/my?m=all', createElement(MyApartmentPage));
    expect(markup).toContain('<option value="all" selected="">All time</option>');
    expect(markup).toContain('Your charges and payments across all months.');
    expect(markup).toContain('aria-label="All-time details"');
    expect(tableTotals(markup)).toContain('6.500');
    expect(tableTotals(markup)).toContain('1.300');
    expect(tableTotals(markup)).toContain('5.200');
    expect(markup).toContain('href="/my/print?m=all"');
    expect(markup.match(/<button[^>]*disabled=""/g)).toHaveLength(2);
  });

  it('keeps archived services with historical charges or payments in the all-time breakdown', () => {
    const markup = renderPage('/my?m=all', createElement(MyApartmentPage));
    const breakdown = markup.match(/<div role="region"[\s\S]*?<\/table>/)?.[0] ?? '';
    expect(breakdown).toContain('>old</td>');
    expect(breakdown).toContain('>legacy</td>');
    expect(breakdown).not.toContain('>unused</td>');
  });

  it('excludes building-wide shared services from resident view and printed statement', () => {
    state.amountsByPeriod['2026-02'].generator = 7000;
    state.payments.push({
      id: 'shared-pay',
      periodId: '2026-02',
      apartmentId: '1',
      serviceId: 'generator',
      amountMinor: 7000,
      paidAt: null,
      method: 'cash',
      note: '',
      recordedBy: 'admin',
      createdAt: null,
    });

    const pageMarkup = renderPage('/my?m=2026-02', createElement(MyApartmentPage));
    expect(pageMarkup).not.toContain('Generator');
    expect(tableTotals(pageMarkup)).toContain('2.000');
    expect(tableTotals(pageMarkup)).toContain('0.700');

    const printMarkup = renderPage('/my/print?m=2026-02', createElement(PrintApartmentPage));
    expect(printMarkup).not.toContain('Generator');
    expect(tableTotals(printMarkup)).toContain('2.000');
    expect(tableTotals(printMarkup)).toContain('0.700');
  });

  it('still filters to a specific historical month', () => {
    const markup = renderPage('/my?m=2026-01', createElement(MyApartmentPage));
    expect(tableTotals(markup)).toContain('1.500');
    expect(tableTotals(markup)).toContain('0.500');
    expect(tableTotals(markup)).toContain('1.000');
    expect(markup).toContain('This month in detail');
    expect(markup).toContain('href="/my/print?m=2026-01"');
    expect(markup).not.toMatch(/<button[^>]*disabled=""/);
  });

  it('falls back to the newest month for an invalid filter', () => {
    const markup = renderPage('/my?m=invalid', createElement(MyApartmentPage));
    expect(markup).toContain(
      '<option value="2026-02" selected="">February 2026</option>',
    );
    expect(tableTotals(markup)).toContain('2.000');
  });

  it('supports All time even with no period documents', () => {
    state.periods = [];
    const markup = renderPage('/my?m=all', createElement(MyApartmentPage));
    expect(markup).toContain('<option value="all" selected="">All time</option>');
    expect(tableTotals(markup)).toContain('6.500');
  });

  it('localizes the all-time option and scope in Arabic', () => {
    state.lang = 'ar';
    const markup = renderPage('/my?m=all', createElement(MyApartmentPage));
    for (const key of ['common.allTime', 'my.subtitleAll', 'my.servicesAll'] as const) {
      expect(markup).toContain(translate('ar', key));
    }
    expect(markup).not.toContain('All time');
  });
});

describe('resident printed statement scope', () => {
  it('prints all-time totals and preserves the all-time return link', () => {
    const markup = renderPage('/my/print?m=all', createElement(PrintApartmentPage));
    expect(markup).toContain('All time');
    expect(markup).toContain('All-time details');
    expect(markup).not.toContain('This month in detail');
    expect(markup).toContain('href="/my?m=all"');
    expect(tableTotals(markup)).toContain('6.500');
    expect(tableTotals(markup)).toContain('1.300');
    expect(tableTotals(markup)).toContain('5.200');
    expect(markup).toContain('>legacy</td>');
  });

  it('preserves monthly statements', () => {
    const markup = renderPage('/my/print?m=2026-01', createElement(PrintApartmentPage));
    expect(markup).toContain('January 2026');
    expect(markup).toContain('This month in detail');
    expect(markup).toContain('href="/my?m=2026-01"');
    expect(tableTotals(markup)).toContain('1.500');
    expect(tableTotals(markup)).toContain('0.500');
    expect(tableTotals(markup)).toContain('1.000');
    expect(markup).not.toContain('>legacy</td>');
  });
});
