import { toDate } from '@/firebase/collections';
import {
  buildPaymentStatuses,
  paymentStatusesFromData,
  type BuildingPaymentStatuses,
} from '@/lib/paymentStatuses';
import { comparePeriodsDesc } from '@/lib/period';
import { normalizePhoneNumber } from '@/lib/phoneAuth';
import { computeTreasury, sharedExpenses, type TreasurySummary } from '@/lib/treasury';
import type {
  Apartment,
  AppUser,
  BuildingSettings,
  Charge,
  Payment,
  Period,
  Service,
  UserPrivileges,
} from '@/types/models';

export interface ResidentPortalSettings {
  name: string;
  address: string;
  currency: string;
  defaultLang: 'en' | 'ar';
}

export interface ResidentPortalRecord {
  active: boolean;
  uid: string;
  phone: string;
  displayName: string;
  role: 'resident';
  privileges: UserPrivileges;
  apartmentId: string | null;
  createdAt: Date | null;
  settings: ResidentPortalSettings | null;
  apartment: Apartment | null;
  services: Service[];
  periods: Period[];
  amountsByPeriod: Record<string, Record<string, number>>;
  payments: Payment[];
  treasurySummary: TreasurySummary | null;
  paymentStatuses: BuildingPaymentStatuses | null;
}

export interface ResidentPortalSnapshot {
  active: boolean;
  profile: AppUser;
  settings: BuildingSettings;
  apartment: Apartment | null;
  services: Service[];
  periods: Period[];
  amountsByPeriod: Record<string, Record<string, number>>;
  payments: Payment[];
  treasurySummary: TreasurySummary | null;
  paymentStatuses: BuildingPaymentStatuses | null;
}

const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const intMinor = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) ? value : 0;

const bool = (value: unknown, fallback = false): boolean =>
  typeof value === 'boolean' ? value : fallback;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const byServiceOrder = (a: Service, b: Service) =>
  a.order !== b.order ? a.order - b.order : a.nameEn.localeCompare(b.nameEn);

const newestPaymentFirst = (a: Payment, b: Payment) => {
  const at = a.paidAt?.getTime() ?? 0;
  const bt = b.paidAt?.getTime() ?? 0;
  if (bt !== at) return bt - at;
  const ac = a.createdAt?.getTime() ?? 0;
  const bc = b.createdAt?.getTime() ?? 0;
  return bc - ac;
};

function safeNormalizePhone(raw: string): string | null {
  if (!raw.trim()) return null;
  try {
    return normalizePhoneNumber(raw);
  } catch {
    return null;
  }
}

/**
 * Builds the read-only per-resident documents published to `residentPortal/{phone}`
 * when the treasurer disables resident password login.
 *
 * Security invariants:
 * - Admin accounts are never published.
 * - Inactive residents contain zero financial or building data (only status metadata).
 * - Each active resident only receives their own apartment, charges, and payments.
 * - `treasurySummary` and `paymentStatuses` are only included when explicitly granted.
 */
export function buildResidentPortalRecords(params: {
  settings: BuildingSettings;
  users: AppUser[];
  apartments: Apartment[];
  services: Service[];
  periods: Period[];
  chargesByPeriod: Record<string, Record<string, Charge>>;
  payments: Payment[];
}): Map<string, ResidentPortalRecord> {
  const { settings, users, apartments, services, periods, chargesByPeriod, payments } = params;

  const apartmentById = new Map(apartments.map((apartment) => [apartment.id, apartment]));
  const sortedServices = [...services].sort(byServiceOrder);
  const sortedPeriods = [...periods].sort((a, b) => comparePeriodsDesc(a.id, b.id));

  const publicSettings: ResidentPortalSettings = {
    name: settings.name,
    address: settings.address,
    currency: settings.currency,
    defaultLang: settings.defaultLang,
  };

  let cachedTreasury: TreasurySummary | null = null;
  const getTreasury = () => {
    if (!cachedTreasury) {
      cachedTreasury = computeTreasury(settings, payments, sharedExpenses(periods));
    }
    return cachedTreasury;
  };

  let cachedPaymentStatuses: BuildingPaymentStatuses | null = null;
  const getPaymentStatuses = () => {
    if (!cachedPaymentStatuses) {
      cachedPaymentStatuses = buildPaymentStatuses({
        apartments,
        services,
        periods,
        chargesByPeriod,
        payments,
      });
    }
    return cachedPaymentStatuses;
  };

  const paymentsByApartment = new Map<string, Payment[]>();
  for (const payment of payments) {
    const bucket = paymentsByApartment.get(payment.apartmentId) ?? [];
    bucket.push(payment);
    paymentsByApartment.set(payment.apartmentId, bucket);
  }
  for (const list of paymentsByApartment.values()) {
    list.sort(newestPaymentFirst);
  }

  const amountsByApartment = new Map<string, Record<string, Record<string, number>>>();
  for (const [periodId, byApartment] of Object.entries(chargesByPeriod)) {
    for (const [apartmentId, charge] of Object.entries(byApartment)) {
      const targetId = charge.apartmentId || apartmentId;
      const byPeriod = amountsByApartment.get(targetId) ?? {};
      byPeriod[periodId] = { ...charge.amountsMinor };
      amountsByApartment.set(targetId, byPeriod);
    }
  }

  const records = new Map<string, ResidentPortalRecord>();

  // Process inactive residents first so an active resident with the same phone always wins.
  const residentUsers = users
    .filter((user) => user.role === 'resident')
    .sort((a, b) => Number(a.active) - Number(b.active));

  for (const user of residentUsers) {
    const phone = safeNormalizePhone(user.phone);
    if (!phone) continue;

    if (!user.active) {
      records.set(phone, {
        active: false,
        uid: user.uid,
        phone,
        displayName: user.displayName,
        role: 'resident',
        privileges: {
          viewTotalBalance: false,
          viewAllPaymentStatuses: false,
        },
        apartmentId: null,
        createdAt: null,
        settings: null,
        apartment: null,
        services: [],
        periods: [],
        amountsByPeriod: {},
        payments: [],
        treasurySummary: null,
        paymentStatuses: null,
      });
      continue;
    }

    const apartmentId = user.apartmentId;
    const apartment = apartmentId ? (apartmentById.get(apartmentId) ?? null) : null;
    const residentAmounts = apartmentId ? (amountsByApartment.get(apartmentId) ?? {}) : {};
    const residentPayments = apartmentId ? (paymentsByApartment.get(apartmentId) ?? []) : [];

    records.set(phone, {
      active: true,
      uid: user.uid,
      phone,
      displayName: user.displayName,
      role: 'resident',
      privileges: {
        viewTotalBalance: user.privileges.viewTotalBalance === true,
        viewAllPaymentStatuses: user.privileges.viewAllPaymentStatuses === true,
      },
      apartmentId,
      createdAt: user.createdAt,
      settings: publicSettings,
      apartment,
      services: sortedServices,
      periods: sortedPeriods,
      amountsByPeriod: residentAmounts,
      payments: residentPayments,
      treasurySummary: user.privileges.viewTotalBalance ? getTreasury() : null,
      paymentStatuses: user.privileges.viewAllPaymentStatuses ? getPaymentStatuses() : null,
    });
  }

  return records;
}

function parseApartment(raw: unknown): Apartment | null {
  if (!isPlainObject(raw)) return null;
  const id = str(raw.id);
  if (!id) return null;
  return {
    id,
    name: str(raw.name, id),
    floor: str(raw.floor),
    number: str(raw.number),
    ownerName: str(raw.ownerName),
    phone: str(raw.phone),
    email: str(raw.email),
    archived: bool(raw.archived),
    order: num(raw.order),
    createdAt: toDate(raw.createdAt),
  };
}

function parseServices(raw: unknown): Service[] {
  if (!Array.isArray(raw)) return [];
  const items: Service[] = [];
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue;
    const id = str(entry.id);
    if (!id) continue;
    items.push({
      id,
      nameEn: str(entry.nameEn, str(entry.nameAr, id)),
      nameAr: str(entry.nameAr, str(entry.nameEn, id)),
      archived: bool(entry.archived),
      order: num(entry.order),
      shared: bool(entry.shared),
      createdAt: toDate(entry.createdAt),
    });
  }
  return items.sort(byServiceOrder);
}

function parsePeriods(raw: unknown): Period[] {
  if (!Array.isArray(raw)) return [];
  const items: Period[] = [];
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue;
    const id = str(entry.id);
    if (!id) continue;
    const [yearRaw, monthRaw] = id.split('-');
    const status =
      entry.status === 'closed' ? 'closed' : entry.status === 'draft' ? 'draft' : 'open';
    const sharedAmountsMinor: Record<string, number> = {};
    if (isPlainObject(entry.sharedAmountsMinor)) {
      for (const [serviceId, value] of Object.entries(entry.sharedAmountsMinor)) {
        const amount = num(value, 0);
        if (amount !== 0) sharedAmountsMinor[serviceId] = Math.round(amount);
      }
    }
    items.push({
      id,
      year: num(entry.year, Number(yearRaw)),
      month: num(entry.month, Number(monthRaw)),
      status,
      notes: str(entry.notes),
      sharedAmountsMinor,
      sharedNote: str(entry.sharedNote),
      createdAt: toDate(entry.createdAt),
      closedAt: toDate(entry.closedAt),
    });
  }
  return items.sort((a, b) => comparePeriodsDesc(a.id, b.id));
}

function parseAmountsByPeriod(raw: unknown): Record<string, Record<string, number>> {
  if (!isPlainObject(raw)) return {};
  const result: Record<string, Record<string, number>> = {};
  for (const [periodId, amounts] of Object.entries(raw)) {
    if (!isPlainObject(amounts)) continue;
    const parsed: Record<string, number> = {};
    for (const [serviceId, value] of Object.entries(amounts)) {
      const amount = num(value, 0);
      if (amount !== 0) parsed[serviceId] = Math.round(amount);
    }
    result[periodId] = parsed;
  }
  return result;
}

function parsePayments(raw: unknown): Payment[] {
  if (!Array.isArray(raw)) return [];
  const items: Payment[] = [];
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue;
    const id = str(entry.id);
    if (!id) continue;
    const method =
      entry.method === 'bank' ? 'bank' : entry.method === 'other' ? 'other' : 'cash';
    items.push({
      id,
      periodId: str(entry.periodId),
      apartmentId: str(entry.apartmentId),
      serviceId: str(entry.serviceId),
      amountMinor: Math.round(num(entry.amountMinor, 0)),
      paidAt: toDate(entry.paidAt),
      method,
      note: str(entry.note),
      recordedBy: str(entry.recordedBy),
      createdAt: toDate(entry.createdAt),
    });
  }
  return items.sort(newestPaymentFirst);
}

function parseTreasurySummary(raw: unknown): TreasurySummary | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.availableMinor !== 'number' || !Number.isSafeInteger(raw.availableMinor)) {
    return null;
  }
  return {
    availableMinor: raw.availableMinor,
    countedMinor: intMinor(raw.countedMinor),
    countedAt: toDate(raw.countedAt),
    collectedSinceMinor: intMinor(raw.collectedSinceMinor),
    paymentCount: intMinor(raw.paymentCount),
    spentMinor: intMinor(raw.spentMinor),
    expenseCount: intMinor(raw.expenseCount),
    unset: raw.unset === true,
  };
}

/** Parses a `residentPortal/{phone}` Firestore document into a runtime snapshot. */
export function residentPortalFromData(
  phoneId: string,
  data: Record<string, unknown>,
): ResidentPortalSnapshot | null {
  if (data.role !== 'resident') return null;
  const uid = str(data.uid);
  const phone = str(data.phone, phoneId);
  if (!uid || !phone) return null;

  const active = bool(data.active, false);
  const rawPrivileges = isPlainObject(data.privileges) ? data.privileges : {};
  const privileges: UserPrivileges = {
    viewTotalBalance: active && rawPrivileges.viewTotalBalance === true,
    viewAllPaymentStatuses: active && rawPrivileges.viewAllPaymentStatuses === true,
  };

  const profile: AppUser = {
    uid,
    phone,
    displayName: str(data.displayName),
    role: 'resident',
    privileges,
    apartmentId: active && typeof data.apartmentId === 'string' && data.apartmentId ? data.apartmentId : null,
    active,
    createdAt: toDate(data.createdAt),
  };

  const rawSettings = isPlainObject(data.settings) ? data.settings : {};
  const settings: BuildingSettings = {
    name: str(rawSettings.name, 'My Building'),
    address: str(rawSettings.address),
    currency: str(rawSettings.currency, 'JOD'),
    defaultLang: rawSettings.defaultLang === 'ar' ? 'ar' : 'en',
    cashOnHandMinor: 0,
    cashCountedAt: null,
    residentPasswordRequired: false,
  };

  if (!active) {
    return {
      active: false,
      profile,
      settings,
      apartment: null,
      services: [],
      periods: [],
      amountsByPeriod: {},
      payments: [],
      treasurySummary: null,
      paymentStatuses: null,
    };
  }

  return {
    active: true,
    profile,
    settings,
    apartment: parseApartment(data.apartment),
    services: parseServices(data.services),
    periods: parsePeriods(data.periods),
    amountsByPeriod: parseAmountsByPeriod(data.amountsByPeriod),
    payments: parsePayments(data.payments),
    treasurySummary: privileges.viewTotalBalance ? parseTreasurySummary(data.treasurySummary) : null,
    paymentStatuses:
      privileges.viewAllPaymentStatuses && isPlainObject(data.paymentStatuses)
        ? paymentStatusesFromData(data.paymentStatuses)
        : null,
  };
}
