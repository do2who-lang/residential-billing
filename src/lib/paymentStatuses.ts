import { computeBilling, mergeChargesByApartment } from '@/lib/billing';
import type {
  Apartment,
  Charge,
  Payment,
  PaymentStatus,
  Period,
  Service,
} from '@/types/models';

export interface PublishedApartmentStatusItem {
  id: string;
  name: string;
  floor: string;
  number: string;
  order: number;
}

export interface PublishedApartmentStatusEntry {
  status: PaymentStatus;
  chargedMinor?: number;
  paidMinor?: number;
  outstandingMinor?: number;
}

export interface BuildingPaymentStatuses {
  apartments: PublishedApartmentStatusItem[];
  all: Record<string, PublishedApartmentStatusEntry>;
  byPeriod: Record<string, Record<string, PublishedApartmentStatusEntry>>;
}

export interface ApartmentPaymentStatusRow extends PublishedApartmentStatusItem {
  status: PaymentStatus;
  chargedMinor?: number;
  paidMinor?: number;
  outstandingMinor?: number;
}

export interface PaymentStatusesSummary {
  total: number;
  billed: number;
  paid: number;
  partial: number;
  unpaid: number;
}

const VALID_STATUSES = new Set<PaymentStatus>(['paid', 'partial', 'unpaid', 'none']);

function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === 'string' && VALID_STATUSES.has(value as PaymentStatus);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Builds the building-wide payment status summary published to
 * `paymentStatuses/summary`. Apartment identity metadata (`id`, `name`,
 * `floor`, `number`, `order`), payment status, and billing totals (`chargedMinor`,
 * `paidMinor`, `outstandingMinor`) are included — never owner contacts, phone
 * numbers, or emails.
 */
export function buildPaymentStatuses(params: {
  apartments: Apartment[];
  services: Service[];
  periods: Period[];
  chargesByPeriod: Record<string, Record<string, Charge>>;
  payments: Payment[];
}): BuildingPaymentStatuses {
  const { apartments, services, periods, chargesByPeriod, payments } = params;

  const apartmentMap = new Map<string, PublishedApartmentStatusItem>();
  const register = (apartment: Apartment) => {
    if (apartmentMap.has(apartment.id)) return;
    apartmentMap.set(apartment.id, {
      id: apartment.id,
      name: apartment.name,
      floor: apartment.floor,
      number: apartment.number,
      order: apartment.order,
    });
  };

  const mergedCharges = mergeChargesByApartment(
    Object.values(chargesByPeriod).flatMap((periodCharges) => Object.values(periodCharges)),
  );
  const allView = computeBilling({ apartments, services, charges: mergedCharges, payments });
  const all: Record<string, PublishedApartmentStatusEntry> = {};
  for (const row of allView.rows) {
    register(row.apartment);
    all[row.apartment.id] = {
      status: row.status,
      chargedMinor: row.chargedMinor,
      paidMinor: row.paidMinor,
      outstandingMinor: row.outstandingMinor,
    };
  }

  const byPeriod: Record<string, Record<string, PublishedApartmentStatusEntry>> = {};
  for (const period of periods) {
    const periodPayments = payments.filter((payment) => payment.periodId === period.id);
    const periodView = computeBilling({
      apartments,
      services,
      charges: chargesByPeriod[period.id] ?? {},
      payments: periodPayments,
    });
    const statuses: Record<string, PublishedApartmentStatusEntry> = {};
    for (const row of periodView.rows) {
      register(row.apartment);
      statuses[row.apartment.id] = {
        status: row.status,
        chargedMinor: row.chargedMinor,
        paidMinor: row.paidMinor,
        outstandingMinor: row.outstandingMinor,
      };
    }
    byPeriod[period.id] = statuses;
  }

  const sortedApartments = Array.from(apartmentMap.values()).sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.name.localeCompare(b.name);
  });

  return { apartments: sortedApartments, all, byPeriod };
}

export function selectPaymentStatusesForScope(
  data: BuildingPaymentStatuses,
  periodId: string | null,
): { rows: ApartmentPaymentStatusRow[]; summary: PaymentStatusesSummary } {
  const statusMap = periodId === null ? data.all : (data.byPeriod[periodId] ?? {});
  const rows: ApartmentPaymentStatusRow[] = [];
  let paid = 0;
  let partial = 0;
  let unpaid = 0;

  for (const apartment of data.apartments) {
    if (!(apartment.id in statusMap)) continue;
    const entry = statusMap[apartment.id];
    rows.push({ ...apartment, ...entry });
    if (entry.status === 'paid') paid += 1;
    else if (entry.status === 'partial') partial += 1;
    else if (entry.status === 'unpaid') unpaid += 1;
  }

  return {
    rows,
    summary: {
      total: rows.length,
      billed: paid + partial + unpaid,
      paid,
      partial,
      unpaid,
    },
  };
}

function parseStatusEntry(raw: unknown): PublishedApartmentStatusEntry | null {
  if (isPaymentStatus(raw)) return { status: raw };
  if (!isPlainObject(raw) || !isPaymentStatus(raw.status)) return null;

  const hasAnyAmount =
    raw.chargedMinor !== undefined ||
    raw.paidMinor !== undefined ||
    raw.outstandingMinor !== undefined;
  if (!hasAnyAmount) return { status: raw.status };

  if (
    typeof raw.chargedMinor !== 'number' ||
    !Number.isSafeInteger(raw.chargedMinor) ||
    typeof raw.paidMinor !== 'number' ||
    !Number.isSafeInteger(raw.paidMinor) ||
    typeof raw.outstandingMinor !== 'number' ||
    !Number.isSafeInteger(raw.outstandingMinor)
  ) {
    return null;
  }

  return {
    status: raw.status,
    chargedMinor: raw.chargedMinor,
    paidMinor: raw.paidMinor,
    outstandingMinor: raw.outstandingMinor,
  };
}

function parseStatusMap(raw: unknown): Record<string, PublishedApartmentStatusEntry> | null {
  if (!isPlainObject(raw)) return null;
  const parsed: Record<string, PublishedApartmentStatusEntry> = {};
  for (const [apartmentId, value] of Object.entries(raw)) {
    if (!apartmentId) return null;
    const entry = parseStatusEntry(value);
    if (!entry) return null;
    parsed[apartmentId] = entry;
  }
  return parsed;
}

/** Parses the summary the admin's app publishes to `paymentStatuses/summary`. */
export function paymentStatusesFromData(
  data: Record<string, unknown>,
): BuildingPaymentStatuses | null {
  if (!Array.isArray(data.apartments)) return null;
  const apartments: PublishedApartmentStatusItem[] = [];
  for (const item of data.apartments) {
    if (!isPlainObject(item)) return null;
    if (typeof item.id !== 'string' || !item.id) return null;
    if (typeof item.name !== 'string') return null;
    if (typeof item.order !== 'number' || !Number.isFinite(item.order)) return null;
    apartments.push({
      id: item.id,
      name: item.name,
      floor: typeof item.floor === 'string' ? item.floor : '',
      number: typeof item.number === 'string' ? item.number : '',
      order: item.order,
    });
  }

  const all = parseStatusMap(data.all);
  if (!all) return null;

  if (!isPlainObject(data.byPeriod)) return null;
  const byPeriod: Record<string, Record<string, PublishedApartmentStatusEntry>> = {};
  for (const [periodId, rawStatuses] of Object.entries(data.byPeriod)) {
    if (!periodId) return null;
    const statuses = parseStatusMap(rawStatuses);
    if (!statuses) return null;
    byPeriod[periodId] = statuses;
  }

  return { apartments, all, byPeriod };
}
