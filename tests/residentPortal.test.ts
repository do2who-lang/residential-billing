import { describe, expect, it } from 'vitest';
import { buildResidentPortalRecords, residentPortalFromData } from '@/lib/residentPortal';
import type {
  Apartment,
  AppUser,
  BuildingSettings,
  Charge,
  Payment,
  Period,
  Service,
} from '@/types/models';

const settings: BuildingSettings = {
  name: 'Cedar Building',
  address: 'Amman',
  currency: 'JOD',
  defaultLang: 'ar',
  cashOnHandMinor: 500_000,
  cashCountedAt: new Date('2026-01-01T00:00:00Z'),
  residentPasswordRequired: false,
};

const apartments: Apartment[] = [
  {
    id: 'apt-1',
    name: 'Apt 1',
    floor: '1',
    number: '101',
    ownerName: 'Alice',
    phone: '0791111111',
    email: 'alice@example.com',
    archived: false,
    order: 0,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: 'apt-2',
    name: 'Apt 2',
    floor: '2',
    number: '201',
    ownerName: 'Bob',
    phone: '0792222222',
    email: 'bob@example.com',
    archived: false,
    order: 1,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  },
];

const services: Service[] = [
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
];

const periods: Period[] = [
  {
    id: '2026-01',
    year: 2026,
    month: 1,
    status: 'open',
    notes: 'January note',
    sharedAmountsMinor: { generator: 20_000 },
    sharedNote: 'Fuel',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    closedAt: null,
  },
];

const chargesByPeriod: Record<string, Record<string, Charge>> = {
  '2026-01': {
    'apt-1': { id: 'apt-1', apartmentId: 'apt-1', amountsMinor: { water: 10_000 } },
    'apt-2': { id: 'apt-2', apartmentId: 'apt-2', amountsMinor: { water: 15_000 } },
  },
};

const payments: Payment[] = [
  {
    id: 'pay-1',
    periodId: '2026-01',
    apartmentId: 'apt-1',
    serviceId: 'water',
    amountMinor: 10_000,
    paidAt: new Date('2026-01-05T00:00:00Z'),
    method: 'cash',
    note: '',
    recordedBy: 'admin-1',
    createdAt: new Date('2026-01-05T00:00:00Z'),
  },
  {
    id: 'pay-2',
    periodId: '2026-01',
    apartmentId: 'apt-2',
    serviceId: 'water',
    amountMinor: 5_000,
    paidAt: new Date('2026-01-06T00:00:00Z'),
    method: 'bank',
    note: '',
    recordedBy: 'admin-1',
    createdAt: new Date('2026-01-06T00:00:00Z'),
  },
];

const users: AppUser[] = [
  {
    uid: 'admin-1',
    phone: '+962790000000',
    displayName: 'Treasurer',
    role: 'admin',
    privileges: { viewTotalBalance: true, viewAllPaymentStatuses: true },
    apartmentId: null,
    active: true,
    createdAt: null,
  },
  {
    uid: 'res-1',
    phone: '0791111111',
    displayName: 'Alice',
    role: 'resident',
    privileges: { viewTotalBalance: false, viewAllPaymentStatuses: false },
    apartmentId: 'apt-1',
    active: true,
    createdAt: new Date('2026-01-02T00:00:00Z'),
  },
  {
    uid: 'res-2',
    phone: '+962792222222',
    displayName: 'Bob',
    role: 'resident',
    privileges: { viewTotalBalance: true, viewAllPaymentStatuses: true },
    apartmentId: 'apt-2',
    active: true,
    createdAt: new Date('2026-01-03T00:00:00Z'),
  },
  {
    uid: 'res-3',
    phone: '+962793333333',
    displayName: 'Inactive Resident',
    role: 'resident',
    privileges: { viewTotalBalance: true, viewAllPaymentStatuses: true },
    apartmentId: 'apt-1',
    active: false,
    createdAt: new Date('2026-01-04T00:00:00Z'),
  },
];

describe('resident portal records', () => {
  it('excludes admins and isolates each active resident to their own apartment and privileges', () => {
    const records = buildResidentPortalRecords({
      settings,
      users,
      apartments,
      services,
      periods,
      chargesByPeriod,
      payments,
    });

    // Admin is never published.
    expect(records.has('+962790000000')).toBe(false);

    // Unprivileged active resident gets only apt-1 data and no treasury/paymentStatuses.
    const alice = records.get('+962791111111');
    expect(alice).toBeDefined();
    expect(alice?.active).toBe(true);
    expect(alice?.apartment?.id).toBe('apt-1');
    expect(alice?.amountsByPeriod).toEqual({ '2026-01': { water: 10_000 } });
    expect(alice?.payments.map((p) => p.id)).toEqual(['pay-1']);
    expect(alice?.treasurySummary).toBeNull();
    expect(alice?.paymentStatuses).toBeNull();
    expect(alice?.settings).toEqual({
      name: 'Cedar Building',
      address: 'Amman',
      currency: 'JOD',
      defaultLang: 'ar',
    });

    // Privileged active resident gets apt-2 data plus treasurySummary and paymentStatuses.
    const bob = records.get('+962792222222');
    expect(bob?.active).toBe(true);
    expect(bob?.apartment?.id).toBe('apt-2');
    expect(bob?.payments.map((p) => p.id)).toEqual(['pay-2']);
    expect(bob?.treasurySummary?.availableMinor).toBe(495_000);
    expect(bob?.paymentStatuses?.all['apt-1']?.status).toBe('paid');
    expect(bob?.paymentStatuses?.all['apt-2']?.status).toBe('partial');
  });

  it('strips all financial and building data from inactive resident records', () => {
    const records = buildResidentPortalRecords({
      settings,
      users,
      apartments,
      services,
      periods,
      chargesByPeriod,
      payments,
    });

    const inactive = records.get('+962793333333');
    expect(inactive).toBeDefined();
    expect(inactive?.active).toBe(false);
    expect(inactive?.apartmentId).toBeNull();
    expect(inactive?.apartment).toBeNull();
    expect(inactive?.settings).toBeNull();
    expect(inactive?.services).toEqual([]);
    expect(inactive?.periods).toEqual([]);
    expect(inactive?.amountsByPeriod).toEqual({});
    expect(inactive?.payments).toEqual([]);
    expect(inactive?.treasurySummary).toBeNull();
    expect(inactive?.paymentStatuses).toBeNull();
  });

  it('parses published records back into runtime snapshots and rejects non-resident data', () => {
    const records = buildResidentPortalRecords({
      settings,
      users,
      apartments,
      services,
      periods,
      chargesByPeriod,
      payments,
    });

    const rawBob = records.get('+962792222222')!;
    const parsed = residentPortalFromData(
      '+962792222222',
      rawBob as unknown as Record<string, unknown>,
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.profile.uid).toBe('res-2');
    expect(parsed?.profile.role).toBe('resident');
    expect(parsed?.settings.cashOnHandMinor).toBe(0);
    expect(parsed?.settings.residentPasswordRequired).toBe(false);
    expect(parsed?.apartment?.name).toBe('Apt 2');
    expect(parsed?.payments[0]?.paidAt).toEqual(new Date('2026-01-06T00:00:00Z'));
    expect(parsed?.treasurySummary?.availableMinor).toBe(495_000);
    expect(parsed?.paymentStatuses?.apartments).toHaveLength(2);

    // Rejects any tampered role value.
    expect(
      residentPortalFromData('+962790000000', {
        ...(rawBob as unknown as Record<string, unknown>),
        role: 'admin',
      }),
    ).toBeNull();
  });
});
