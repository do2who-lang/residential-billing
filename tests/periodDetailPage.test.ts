import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type Lang, type TranslationKey } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import type { Apartment, Charge, Payment, Period, Service } from '@/types/models';

const state = vi.hoisted(() => ({
  lang: 'en' as Lang,
  period: null as Period | null,
  apartments: [] as Apartment[],
  services: [] as Service[],
  charges: {} as Record<string, Charge>,
  payments: [] as Payment[],
}));

vi.mock('@/hooks/usePeriods', () => ({
  usePeriods: () => ({
    periods: state.period ? [state.period] : [],
    byId: new Map(state.period ? [[state.period.id, state.period]] : []),
    loading: false,
  }),
}));
vi.mock('@/hooks/useApartments', () => ({
  useApartments: () => ({ apartments: state.apartments }),
}));
vi.mock('@/hooks/useServices', () => ({
  useServices: () => ({
    services: state.services,
    active: state.services.filter((service) => !service.archived),
  }),
}));
vi.mock('@/hooks/useCharges', () => ({
  useCharges: () => ({ charges: state.charges }),
}));
vi.mock('@/hooks/usePayments', () => ({
  usePaymentsForPeriod: () => ({ payments: state.payments }),
}));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ profile: { uid: 'admin-1', role: 'admin' } }),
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
vi.mock('@/api/charges', () => ({ setChargeAmount: vi.fn() }));
vi.mock('@/api/periods', () => ({
  clearSharedLeftovers: vi.fn(),
  copyAmountsFrom: vi.fn(),
  setPeriodStatus: vi.fn(),
  setSharedAmount: vi.fn(),
  updateSharedNote: vi.fn(),
}));
vi.mock('@/api/payments', () => ({
  deletePayment: vi.fn(),
  deletePayments: vi.fn(),
  recordPayment: vi.fn(),
  setCellPayment: vi.fn(),
}));

import { PeriodDetailPage } from '@/pages/PeriodDetailPage';

function renderDetail(periodId = '2026-11') {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [`/periods/${periodId}`] },
      createElement(
        Routes,
        null,
        createElement(Route, {
          path: '/periods/:periodId',
          element: createElement(PeriodDetailPage),
        }),
      ),
    ),
  );
}

beforeEach(() => {
  state.lang = 'en';
  state.period = {
    id: '2026-11',
    year: 2026,
    month: 11,
    status: 'open',
    notes: '',
    sharedAmountsMinor: { generator: 15000, oldShared: 2500 },
    sharedNote: 'Generator fuel & old repair',
    createdAt: null,
    closedAt: null,
  };
  state.apartments = [
    {
      id: 'apt-1',
      name: 'Apartment 1',
      floor: '1',
      number: '1',
      ownerName: '',
      phone: '',
      email: '',
      archived: false,
      order: 0,
      createdAt: null,
    },
  ];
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
    {
      id: 'generator',
      nameEn: 'Generator',
      nameAr: 'مولد',
      archived: false,
      order: 1,
      shared: true,
      createdAt: null,
    },
    {
      id: 'oldShared',
      nameEn: 'Archived Shared',
      nameAr: 'مشترك مؤرشف',
      archived: true,
      order: 2,
      shared: true,
      createdAt: null,
    },
    {
      id: 'unusedArchivedShared',
      nameEn: 'Unused Archived Shared',
      nameAr: 'مشترك مؤرشف غير مستخدم',
      archived: true,
      order: 3,
      shared: true,
      createdAt: null,
    },
  ];
  state.charges = {
    'apt-1': { id: 'apt-1', apartmentId: 'apt-1', amountsMinor: { water: 5000 } },
  };
  state.payments = [];
});

describe('PeriodDetailPage shared expenses visibility', () => {
  it('shows the shared expenses KPI card and active or recorded historical shared services', () => {
    const markup = renderDetail();

    expect(markup).toContain('lg:grid-cols-5');
    expect(markup).toContain('Shared expenses');
    expect(markup).toContain('17.500');
    expect(markup).toContain(translate('en', 'shared.deducted'));
    expect(markup).toContain('Generator');
    expect(markup).toContain('Archived Shared');
    expect(markup).toContain('value="2.500"');
    expect(markup).not.toContain('Unused Archived Shared');
  });

  it('shows zero shared expenses with not-set hint when no shared amounts exist', () => {
    state.period!.sharedAmountsMinor = {};
    const markup = renderDetail();

    expect(markup).toContain(formatMoney(0, 'JOD', 'en'));
    expect(markup).toContain(translate('en', 'shared.notSet'));
  });
});
