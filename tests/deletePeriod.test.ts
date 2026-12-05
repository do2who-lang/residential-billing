import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDocs: vi.fn(),
  query: vi.fn((col: unknown, filter: unknown) => ({ col, filter })),
  where: vi.fn((field: string, op: string, value: string) => ({ field, op, value })),
  batchDelete: vi.fn(),
  batchCommit: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  Timestamp: { now: () => 'timestamp' },
  deleteField: vi.fn(),
  getDoc: vi.fn(),
  getDocs: mocks.getDocs,
  query: mocks.query,
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  where: mocks.where,
  writeBatch: () => {
    const batch = { delete: mocks.batchDelete, set: vi.fn(), update: vi.fn(), commit: mocks.batchCommit };
    mocks.writeBatch(batch);
    return batch;
  },
}));

vi.mock('@/firebase/collections', () => ({
  db: {},
  chargesCol: (id: string) => `periods/${id}/charges`,
  chargeDocRef: vi.fn(),
  chargeRawRef: vi.fn(),
  paymentsRawCol: () => 'payments',
  paymentRawRef: vi.fn(),
  periodDocRef: (id: string) => `periods/${id}`,
  periodRawRef: (id: string) => `periods/${id}`,
}));

import { deletePeriod } from '@/api/periods';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.batchCommit.mockResolvedValue(undefined);
});

describe('deletePeriod', () => {
  it('deletes the period charges, its payments, and the period document', async () => {
    mocks.getDocs.mockImplementation(async (target: unknown) => {
      if (target === 'periods/2026-01/charges') {
        return { docs: [{ ref: 'charge-ref-1' }, { ref: 'charge-ref-2' }] };
      }
      return { docs: [{ ref: 'pay-ref-1' }] };
    });

    await deletePeriod('2026-01');

    expect(mocks.where).toHaveBeenCalledWith('periodId', '==', '2026-01');
    expect(mocks.batchDelete.mock.calls.map((c) => c[0])).toEqual([
      'charge-ref-1',
      'charge-ref-2',
      'pay-ref-1',
      'periods/2026-01',
    ]);
    expect(mocks.batchCommit).toHaveBeenCalledTimes(1);
  });

  it('chunks deletions across multiple batches when exceeding 450 documents', async () => {
    const manyCharges = Array.from({ length: 460 }, (_, index) => ({ ref: `charge-${index}` }));
    mocks.getDocs.mockImplementation(async (target: unknown) => {
      if (target === 'periods/2026-01/charges') {
        return { docs: manyCharges };
      }
      return { docs: [{ ref: 'pay-1' }] };
    });

    await deletePeriod('2026-01');

    expect(mocks.batchDelete).toHaveBeenCalledTimes(462);
    expect(mocks.batchCommit).toHaveBeenCalledTimes(2);
  });
});
