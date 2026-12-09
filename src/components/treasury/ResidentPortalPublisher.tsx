import { useEffect, useMemo, useRef, useState } from 'react';
import { deleteDoc, getDocs, serverTimestamp, setDoc } from 'firebase/firestore';
import { useI18n } from '@/context/I18nContext';
import { useSettings } from '@/context/SettingsContext';
import {
  authSettingsRef,
  residentPortalCol,
  residentPortalDocRef,
} from '@/firebase/collections';
import { useApartments } from '@/hooks/useApartments';
import { useAllCharges } from '@/hooks/useCharges';
import { useAllPayments } from '@/hooks/usePayments';
import { usePeriods } from '@/hooks/usePeriods';
import { useResidents } from '@/hooks/useResidents';
import { useServices } from '@/hooks/useServices';
import { errorKey } from '@/lib/errors';
import { buildResidentPortalRecords } from '@/lib/residentPortal';
import { Banner } from '@/components/ui/Feedback';

/**
 * Keeps `settings/auth` and `residentPortal/{phone}` synchronized while an
 * admin is signed in.
 *
 * - When `settings.residentPasswordRequired` is `false`, publishes a read-only
 *   per-resident snapshot for every resident phone number (diffed per phone so
 *   only changed records are written) and removes stale records before enabling
 *   `settings/auth.residentPasswordRequired = false`.
 * - When `settings.residentPasswordRequired` is `true`, locks `settings/auth`
 *   immediately and removes any published `residentPortal/*` records.
 */
export function ResidentPortalPublisher() {
  const { t } = useI18n();
  const { settings, loading: settingsLoading, error: settingsError } = useSettings();
  const { users, loading: usersLoading, error: usersError } = useResidents();
  const { apartments, loading: apartmentsLoading, error: apartmentsError } = useApartments();
  const { services, loading: servicesLoading, error: servicesError } = useServices();
  const { periods, loading: periodsLoading, error: periodsError } = usePeriods();
  const { byPeriod, loading: chargesLoading, error: chargesError } = useAllCharges();
  const { payments, loading: paymentsLoading, error: paymentsError } = useAllPayments();

  const [publishError, setPublishError] = useState<ReturnType<typeof errorKey> | null>(null);
  const lastAuthPolicy = useRef<boolean | null>(null);
  const lastPublishedByPhone = useRef<Map<string, string>>(new Map());
  const remoteChecked = useRef(false);
  const publishQueue = useRef<Promise<void>>(Promise.resolve());

  const passwordRequired = settings.residentPasswordRequired;

  const records = useMemo(
    () =>
      passwordRequired
        ? new Map()
        : buildResidentPortalRecords({
            settings,
            users,
            apartments,
            services,
            periods,
            chargesByPeriod: byPeriod,
            payments,
          }),
    [passwordRequired, settings, users, apartments, services, periods, byPeriod, payments],
  );

  const rawSourceError =
    usersError ??
    apartmentsError ??
    servicesError ??
    periodsError ??
    chargesError ??
    paymentsError;
  const sourceError = settingsError ?? (rawSourceError ? errorKey(rawSourceError) : null);

  useEffect(() => {
    if (sourceError) {
      setPublishError(sourceError);
      return;
    }
    if (
      settingsLoading ||
      usersLoading ||
      apartmentsLoading ||
      servicesLoading ||
      periodsLoading ||
      chargesLoading ||
      paymentsLoading
    ) {
      return;
    }

    const serializedByPhone = new Map<string, string>();
    for (const [phone, record] of records.entries()) {
      serializedByPhone.set(phone, JSON.stringify(record));
    }

    publishQueue.current = publishQueue.current
      .then(async () => {
        if (passwordRequired) {
          if (lastAuthPolicy.current !== true) {
            await setDoc(authSettingsRef(), {
              residentPasswordRequired: true,
              updatedAt: serverTimestamp(),
            });
            lastAuthPolicy.current = true;
          }

          if (!remoteChecked.current || lastPublishedByPhone.current.size > 0) {
            const existing = await getDocs(residentPortalCol());
            await Promise.all(existing.docs.map((entry) => deleteDoc(entry.ref)));
            lastPublishedByPhone.current.clear();
            remoteChecked.current = true;
          }
          setPublishError(null);
          return;
        }

        const existingRemotePhones = new Set<string>();
        if (!remoteChecked.current) {
          const existing = await getDocs(residentPortalCol());
          for (const entry of existing.docs) {
            existingRemotePhones.add(entry.id);
          }
        }

        const writes: Array<Promise<void>> = [];
        for (const [phone, record] of records.entries()) {
          const nextSerialized = serializedByPhone.get(phone)!;
          if (lastPublishedByPhone.current.get(phone) !== nextSerialized) {
            writes.push(
              setDoc(residentPortalDocRef(phone), {
                ...record,
                updatedAt: serverTimestamp(),
              }).then(() => {
                lastPublishedByPhone.current.set(phone, nextSerialized);
              }),
            );
          }
        }

        const stalePhones = new Set<string>();
        for (const phone of lastPublishedByPhone.current.keys()) {
          if (!records.has(phone)) stalePhones.add(phone);
        }
        for (const phone of existingRemotePhones) {
          if (!records.has(phone)) stalePhones.add(phone);
        }

        for (const phone of stalePhones) {
          writes.push(
            deleteDoc(residentPortalDocRef(phone)).then(() => {
              lastPublishedByPhone.current.delete(phone);
            }),
          );
        }

        await Promise.all(writes);
        remoteChecked.current = true;

        if (lastAuthPolicy.current !== false) {
          await setDoc(authSettingsRef(), {
            residentPasswordRequired: false,
            updatedAt: serverTimestamp(),
          });
          lastAuthPolicy.current = false;
        }

        setPublishError(null);
      })
      .catch((error: unknown) => {
        setPublishError(errorKey(error));
      });
  }, [
    apartmentsLoading,
    chargesLoading,
    passwordRequired,
    paymentsLoading,
    periodsLoading,
    records,
    servicesLoading,
    settingsLoading,
    sourceError,
    usersLoading,
  ]);

  if (!publishError) return null;
  return (
    <Banner tone="error" className="mb-4">
      {t('residentPortal.syncError', { error: t(publishError) })}
    </Banner>
  );
}
