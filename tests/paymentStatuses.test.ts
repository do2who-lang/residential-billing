import { describe, expect, it } from 'vitest';
import {
  buildPaymentStatuses,
  paymentStatusesFromData,
  selectPaymentStatusesForScope,
} from '@/lib/paymentStatuses';
import type { Apartment, Charge, Payment, Period, Service } from '@/types/models';

const apt = (id: string, order: number, archived = false): Apartment => ({
  id,
  name: `Apartment ${id}`,
  floor: '1',
  number: id,
  ownerName: `Owner ${id}`,
  phone: '+962790000000',
  email: `owner${id}@example.com`,
  archived,
  order,
  createdAt: null,
});

const svc = (id: string, shared = false): Service => ({
  id,
  nameEn: id,
  nameAr: id,
  archived: false,
  order: 0,
  shared,
  createdAt: null,
});

const period = (id: string): Period => {
  const [year, month] = id.split('-').map(Number);
  return {
    id,
    year,
    month,
    status: 'open',
    notes: '',
    sharedAmountsMinor: {},
    sharedNote: '',
    createdAt: null,
    closedAt: null,
  };
};

const charge = (apartmentId: string, amountsMinor: Record<string, number>): Charge => ({
  id: apartmentId,
  apartmentId,
  amountsMinor,
});

const payment = (
  periodId: string,
  apartmentId: string,
  serviceId: string,
  amountMinor: number,
): Payment => ({
  id: `${periodId}-${apartmentId}-${serviceId}`,
  periodId,
  apartmentId,
  serviceId,
  amountMinor,
  paidAt: null,
  method: 'cash',
  note: '',
  recordedBy: 'admin',
  createdAt: null,
});

describe('buildPaymentStatuses', () => {
  it('computes all-time and per-period statuses without exposing private apartment fields', () => {
    const published = buildPaymentStatuses({
      apartments: [apt('1', 0), apt('2', 1), apt('3', 2), apt('9', 3, true)],
      services: [svc('water'), svc('generator', true)],
      periods: [period('2026-01'), period('2026-02')],
      chargesByPeriod: {
        '2026-01': {
          '1': charge('1', { water: 5000, generator: 9000 }),
          '2': charge('2', { water: 5000 }),
          '9': charge('9', { water: 2000 }),
        },
        '2026-02': {
          '1': charge('1', { water: 5000 }),
          '2': charge('2', { water: 5000 }),
        },
      },
      payments: [
        payment('2026-01', '1', 'water', 5000),
        payment('2026-01', '2', 'water', 2000),
        payment('2026-02', '1', 'water', 5000),
      ],
    });

    expect(published.apartments).toEqual([
      { id: '1', name: 'Apartment 1', floor: '1', number: '1', order: 0 },
      { id: '2', name: 'Apartment 2', floor: '1', number: '2', order: 1 },
      { id: '3', name: 'Apartment 3', floor: '1', number: '3', order: 2 },
      { id: '9', name: 'Apartment 9', floor: '1', number: '9', order: 3 },
    ]);
    for (const item of published.apartments) {
      expect(item).not.toHaveProperty('ownerName');
      expect(item).not.toHaveProperty('phone');
      expect(item).not.toHaveProperty('email');
    }

    expect(published.all).toEqual({
      '1': { status: 'paid', chargedMinor: 10000, paidMinor: 10000, outstandingMinor: 0 },
      '2': { status: 'partial', chargedMinor: 10000, paidMinor: 2000, outstandingMinor: 8000 },
      '3': { status: 'none', chargedMinor: 0, paidMinor: 0, outstandingMinor: 0 },
      '9': { status: 'unpaid', chargedMinor: 2000, paidMinor: 0, outstandingMinor: 2000 },
    });
    expect(published.byPeriod['2026-01']).toEqual({
      '1': { status: 'paid', chargedMinor: 5000, paidMinor: 5000, outstandingMinor: 0 },
      '2': { status: 'partial', chargedMinor: 5000, paidMinor: 2000, outstandingMinor: 3000 },
      '3': { status: 'none', chargedMinor: 0, paidMinor: 0, outstandingMinor: 0 },
      '9': { status: 'unpaid', chargedMinor: 2000, paidMinor: 0, outstandingMinor: 2000 },
    });
    // Archived apartment 9 has no money in 2026-02, so it is excluded from that period's statuses.
    expect(published.byPeriod['2026-02']).toEqual({
      '1': { status: 'paid', chargedMinor: 5000, paidMinor: 5000, outstandingMinor: 0 },
      '2': { status: 'unpaid', chargedMinor: 5000, paidMinor: 0, outstandingMinor: 5000 },
      '3': { status: 'none', chargedMinor: 0, paidMinor: 0, outstandingMinor: 0 },
    });
  });
});

describe('selectPaymentStatusesForScope', () => {
  const data = buildPaymentStatuses({
    apartments: [apt('1', 0), apt('2', 1), apt('3', 2)],
    services: [svc('water')],
    periods: [period('2026-01'), period('2026-02')],
    chargesByPeriod: {
      '2026-01': { '1': charge('1', { water: 5000 }), '2': charge('2', { water: 5000 }) },
      '2026-02': { '1': charge('1', { water: 5000 }) },
    },
    payments: [
      payment('2026-01', '1', 'water', 5000),
      payment('2026-01', '2', 'water', 2000),
      payment('2026-02', '1', 'water', 5000),
    ],
  });

  it('summarizes billed counts while excluding unbilled apartments from billed total', () => {
    const scope = selectPaymentStatusesForScope(data, '2026-01');
    expect(scope.summary).toEqual({ total: 3, billed: 2, paid: 1, partial: 1, unpaid: 0 });
    expect(
      scope.rows.map((r) => [r.id, r.status, r.chargedMinor, r.paidMinor, r.outstandingMinor]),
    ).toEqual([
      ['1', 'paid', 5000, 5000, 0],
      ['2', 'partial', 5000, 2000, 3000],
      ['3', 'none', 0, 0, 0],
    ]);
  });

  it('returns empty rows for an unknown period and supports all-time scope', () => {
    expect(selectPaymentStatusesForScope(data, '2025-01')).toEqual({
      rows: [],
      summary: { total: 0, billed: 0, paid: 0, partial: 0, unpaid: 0 },
    });
    expect(selectPaymentStatusesForScope(data, null).summary).toEqual({
      total: 3,
      billed: 2,
      paid: 1,
      partial: 1,
      unpaid: 0,
    });
  });
});

describe('paymentStatusesFromData', () => {
  it('parses new entries with amounts, legacy string entries, and rejects malformed ones', () => {
    const valid = {
      apartments: [{ id: '1', name: 'Apt 1', floor: '1', number: '101', order: 0 }],
      all: {
        '1': { status: 'paid', chargedMinor: 5000, paidMinor: 5000, outstandingMinor: 0 },
      },
      byPeriod: {
        '2026-01': {
          '1': { status: 'paid', chargedMinor: 5000, paidMinor: 5000, outstandingMinor: 0 },
        },
      },
    };
    expect(paymentStatusesFromData(valid)).toEqual(valid);

    const legacy = {
      apartments: [{ id: '1', name: 'Apt 1', floor: '1', number: '101', order: 0 }],
      all: { '1': 'paid' },
      byPeriod: { '2026-01': { '1': 'paid' } },
    };
    expect(paymentStatusesFromData(legacy)).toEqual({
      apartments: [{ id: '1', name: 'Apt 1', floor: '1', number: '101', order: 0 }],
      all: { '1': { status: 'paid' } },
      byPeriod: { '2026-01': { '1': { status: 'paid' } } },
    });

    expect(paymentStatusesFromData({})).toBeNull();
    expect(
      paymentStatusesFromData({
        ...valid,
        all: { '1': 'invalid-status' },
      }),
    ).toBeNull();
    expect(
      paymentStatusesFromData({
        ...valid,
        all: { '1': { status: 'paid', chargedMinor: 12.5, paidMinor: 0, outstandingMinor: 0 } },
      }),
    ).toBeNull();
    expect(
      paymentStatusesFromData({
        ...valid,
        all: { '1': { status: 'paid', chargedMinor: 5000 } },
      }),
    ).toBeNull();
    expect(
      paymentStatusesFromData({
        ...valid,
        apartments: [{ id: '', name: 'Apt 1', order: 0 }],
      }),
    ).toBeNull();
  });
});
