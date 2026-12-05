import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { paymentStatusesSummaryRef } from '@/firebase/collections';
import {
  paymentStatusesFromData,
  type BuildingPaymentStatuses,
} from '@/lib/paymentStatuses';

export function useBuildingPaymentStatuses(enabled: boolean) {
  const [data, setData] = useState<BuildingPaymentStatuses | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!enabled) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    const unsubscribe = onSnapshot(
      paymentStatusesSummaryRef(),
      (snapshot) => {
        if (!snapshot.exists()) {
          setData(null);
          setLoading(false);
          setError(null);
          return;
        }

        const parsed = paymentStatusesFromData(snapshot.data());
        setData(parsed);
        setLoading(false);
        setError(parsed ? null : new Error('The published payment statuses summary is invalid.'));
      },
      (snapshotError) => {
        setError(snapshotError);
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [enabled]);

  return { data, loading, error };
}
