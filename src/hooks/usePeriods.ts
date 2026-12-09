import { useEffect, useMemo, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { useAuth } from '@/context/AuthContext';
import { periodsCol } from '@/firebase/collections';
import { comparePeriodsDesc } from '@/lib/period';
import type { Period } from '@/types/models';

export function usePeriods() {
  const { phonePortal } = useAuth();
  const [periods, setPeriods] = useState<Period[]>([]);
  const [loading, setLoading] = useState(!phonePortal);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (phonePortal) {
      setLoading(false);
      setError(null);
      return;
    }
    const unsubscribe = onSnapshot(
      periodsCol(),
      (snapshot) => {
        setPeriods(snapshot.docs.map((d) => d.data()).sort((a, b) => comparePeriodsDesc(a.id, b.id)));
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err);
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [phonePortal]);

  const effectivePeriods = phonePortal ? phonePortal.periods : periods;

  const byId = useMemo(() => {
    const map = new Map<string, Period>();
    for (const period of effectivePeriods) map.set(period.id, period);
    return map;
  }, [effectivePeriods]);

  if (phonePortal) {
    return { periods: effectivePeriods, byId, loading: false, error: null };
  }

  return { periods: effectivePeriods, byId, loading, error };
}

export function usePeriod(periodId: string | undefined) {
  const { byId, loading, error } = usePeriods();
  return { period: periodId ? byId.get(periodId) ?? null : null, loading, error };
}
