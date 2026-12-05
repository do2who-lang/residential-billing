import { useEffect, useMemo, useRef, useState } from 'react';
import { serverTimestamp, setDoc } from 'firebase/firestore';
import { useI18n } from '@/context/I18nContext';
import { paymentStatusesSummaryRef } from '@/firebase/collections';
import { useApartments } from '@/hooks/useApartments';
import { useAllCharges } from '@/hooks/useCharges';
import { useAllPayments } from '@/hooks/usePayments';
import { usePeriods } from '@/hooks/usePeriods';
import { useServices } from '@/hooks/useServices';
import { errorKey } from '@/lib/errors';
import { buildPaymentStatuses } from '@/lib/paymentStatuses';
import { Banner } from '@/components/ui/Feedback';

export function PaymentStatusesPublisher() {
  const { t } = useI18n();
  const { apartments, loading: apartmentsLoading, error: apartmentsError } = useApartments();
  const { services, loading: servicesLoading, error: servicesError } = useServices();
  const { periods, loading: periodsLoading, error: periodsError } = usePeriods();
  const { byPeriod, loading: chargesLoading, error: chargesError } = useAllCharges();
  const { payments, loading: paymentsLoading, error: paymentsError } = useAllPayments();
  const [publishError, setPublishError] = useState<ReturnType<typeof errorKey> | null>(null);
  const lastPublished = useRef<string | null>(null);
  const publishQueue = useRef<Promise<void>>(Promise.resolve());

  const published = useMemo(
    () =>
      buildPaymentStatuses({
        apartments,
        services,
        periods,
        chargesByPeriod: byPeriod,
        payments,
      }),
    [apartments, services, periods, byPeriod, payments],
  );

  const rawSourceError =
    apartmentsError ?? servicesError ?? periodsError ?? chargesError ?? paymentsError;
  const sourceError = rawSourceError ? errorKey(rawSourceError) : null;

  useEffect(() => {
    if (sourceError) {
      setPublishError(sourceError);
      return;
    }
    if (
      apartmentsLoading ||
      servicesLoading ||
      periodsLoading ||
      chargesLoading ||
      paymentsLoading
    ) {
      return;
    }

    const payload = JSON.stringify(published);
    if (payload === lastPublished.current) return;

    publishQueue.current = publishQueue.current
      .then(async () => {
        if (payload === lastPublished.current) return;
        await setDoc(paymentStatusesSummaryRef(), {
          ...published,
          updatedAt: serverTimestamp(),
        });
        lastPublished.current = payload;
        setPublishError(null);
      })
      .catch((error: unknown) => {
        setPublishError(errorKey(error));
      });
  }, [
    apartmentsLoading,
    servicesLoading,
    periodsLoading,
    chargesLoading,
    paymentsLoading,
    sourceError,
    published,
  ]);

  if (!publishError) return null;
  return (
    <Banner tone="error" className="mb-4">
      {t('paymentStatuses.syncError', { error: t(publishError) })}
    </Banner>
  );
}
