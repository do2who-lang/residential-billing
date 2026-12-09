import { useEffect, useMemo, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { useAuth } from '@/context/AuthContext';
import { servicesCol } from '@/firebase/collections';
import type { Service } from '@/types/models';

const byOrder = (a: Service, b: Service) =>
  a.order !== b.order ? a.order - b.order : a.nameEn.localeCompare(b.nameEn);

export function useServices() {
  const { phonePortal } = useAuth();
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(!phonePortal);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (phonePortal) {
      setLoading(false);
      setError(null);
      return;
    }
    const unsubscribe = onSnapshot(
      servicesCol(),
      (snapshot) => {
        setServices(snapshot.docs.map((d) => d.data()).sort(byOrder));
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

  const effectiveServices = phonePortal ? phonePortal.services : services;
  const active = useMemo(() => effectiveServices.filter((s) => !s.archived), [effectiveServices]);
  const archived = useMemo(() => effectiveServices.filter((s) => s.archived), [effectiveServices]);

  if (phonePortal) {
    return { services: effectiveServices, active, archived, loading: false, error: null };
  }

  return { services: effectiveServices, active, archived, loading, error };
}
