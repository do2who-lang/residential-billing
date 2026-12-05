import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  setDoc: vi.fn(),
  deleteField: vi.fn(() => '__DELETE_FIELD__'),
  chargeRawRef: vi.fn((periodId: string, apartmentId: string) => `periods/${periodId}/charges/${apartmentId}`),
}));

vi.mock('firebase/firestore', () => ({
  deleteField: mocks.deleteField,
  setDoc: mocks.setDoc,
}));
vi.mock('@/firebase/collections', () => ({
  chargeRawRef: mocks.chargeRawRef,
}));
vi.mock('@/context/I18nContext', () => ({
  useI18n: () => ({ lang: 'en' }),
}));

import { setChargeAmount } from '@/api/charges';
import { parseCellDraft } from '@/components/billing/AmountCell';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.setDoc.mockResolvedValue(undefined);
});

describe('parseCellDraft', () => {
  it('treats blank input as clearing the cell to zero', () => {
    expect(parseCellDraft('')).toBe(0);
    expect(parseCellDraft('   ')).toBe(0);
  });

  it('rejects negative and non-numeric drafts', () => {
    expect(parseCellDraft('-5')).toBeNull();
    expect(parseCellDraft('-0.001')).toBeNull();
    expect(parseCellDraft('abc')).toBeNull();
  });

  it('parses valid non-negative amounts into minor units', () => {
    expect(parseCellDraft('0')).toBe(0);
    expect(parseCellDraft('12.5')).toBe(12500);
    expect(parseCellDraft('١٢٫٥')).toBe(12500);
  });
});

describe('setChargeAmount', () => {
  it('clamps negative values to zero and deletes the field', async () => {
    await setChargeAmount('2026-11', 'apt-1', 'water', -5000);

    expect(mocks.setDoc).toHaveBeenCalledWith(
      'periods/2026-11/charges/apt-1',
      { apartmentId: 'apt-1', amountsMinor: { water: '__DELETE_FIELD__' } },
      { merge: true },
    );
  });

  it('rounds positive values to integer minor units', async () => {
    await setChargeAmount('2026-11', 'apt-1', 'water', 12500.4);

    expect(mocks.setDoc).toHaveBeenCalledWith(
      'periods/2026-11/charges/apt-1',
      { apartmentId: 'apt-1', amountsMinor: { water: 12500 } },
      { merge: true },
    );
  });
});
