'use client';

import { useEffect, useState } from 'react';
import { BellRing, CircleAlert, Loader2, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { urlBase64ToUint8Array } from '@/lib/notifications/push';

type SupportState = 'checking' | 'unsupported' | 'not-configured' | 'ready';

function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

async function getRegistration(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('serviceWorker unsupported');
  }
  const existing = await navigator.serviceWorker.getRegistration('/sw.js');
  if (existing) return existing;
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

/**
 * "Push notifications" card — Web Push subscription for this device.
 * Unlike the in-tab browser notifications, pushes are delivered by the
 * service worker through the browser's push service, so they arrive with
 * the app/browser closed (and on iPhone, once installed to the Home
 * Screen).
 */
export function PushNotificationsCard({ className }: { className?: string }) {
  const t = useTranslations('Settings.pushNotifications');
  const [support, setSupport] = useState<SupportState>('checking');
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [iosNeedsInstall, setIosNeedsInstall] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      const supported =
        typeof window !== 'undefined' &&
        window.isSecureContext &&
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window;
      if (!supported) {
        if (!cancelled) setSupport('unsupported');
        return;
      }
      if (isIos() && !isStandalone()) {
        setIosNeedsInstall(true);
      }
      try {
        const res = await fetch('/api/push/key', { cache: 'no-store' });
        const data = (await res.json().catch(() => ({}))) as {
          publicKey?: string | null;
        };
        if (!data.publicKey) {
          if (!cancelled) setSupport('not-configured');
          return;
        }
      } catch {
        if (!cancelled) setSupport('not-configured');
        return;
      }
      if (!cancelled) setSupport('ready');
      try {
        const registration = await getRegistration();
        const subscription = await registration.pushManager.getSubscription();
        if (!cancelled) setSubscribed(Boolean(subscription));
      } catch {
        // No SW registration yet — the toggle will subscribe on demand.
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const onToggle = async (next: boolean) => {
    setBusy(true);
    try {
      const registration = await getRegistration();
      if (!next) {
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          await fetch('/api/push/subscribe', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: subscription.endpoint }),
          }).catch(() => undefined);
          await subscription.unsubscribe().catch(() => undefined);
        }
        setSubscribed(false);
        return;
      }

      if (Notification.permission === 'denied') {
        toast.error(t('permissionBlocked'), { description: t('deniedHint') });
        return;
      }
      const permission =
        Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission();
      if (permission !== 'granted') {
        toast.error(t('permissionBlocked'), { description: t('deniedHint') });
        return;
      }

      const keyRes = await fetch('/api/push/key', { cache: 'no-store' });
      const keyData = (await keyRes.json().catch(() => ({}))) as {
        publicKey?: string | null;
      };
      if (!keyData.publicKey) {
        toast.error(t('notConfigured'));
        setSupport('not-configured');
        return;
      }

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
        });
      }
      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!res.ok) {
        await subscription.unsubscribe().catch(() => undefined);
        toast.error(t('enableFailed'));
        setSubscribed(false);
        return;
      }
      setSubscribed(true);
      toast.success(t('statusEnabled'));
    } catch (err) {
      console.error('[PushNotificationsCard] toggle failed:', err);
      toast.error(t('enableFailed'));
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: t('testTitle'), body: t('testBody') }),
      });
      if (!res.ok) {
        toast.error(t('testFailed'));
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        sent?: number;
        failed?: number;
      };
      if ((data.sent ?? 0) > 0) {
        toast.success(t('testSent'));
      } else {
        toast.error(t('noSubscriptions'));
      }
    } catch {
      toast.error(t('testFailed'));
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Smartphone className="size-4 text-muted-foreground" />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {iosNeedsInstall && (
          <p className="flex items-start gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-700 dark:text-sky-300">
            <Smartphone className="mt-0.5 size-3.5 shrink-0" />
            <span>{t('iosHint')}</span>
          </p>
        )}

        {support === 'checking' ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
          </p>
        ) : support === 'unsupported' ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CircleAlert className="size-4 shrink-0" />
            {t('unsupported')}
          </p>
        ) : support === 'not-configured' ? (
          <p className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>{t('notConfigured')}</span>
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  {t('toggleLabel')}
                </p>
                <p className="text-xs text-muted-foreground">{t('toggleDesc')}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {busy && (
                  <Loader2 className="size-4 animate-spin text-muted-foreground" />
                )}
                <Switch
                  checked={subscribed}
                  onCheckedChange={(next) => void onToggle(next)}
                  disabled={busy}
                  aria-label={t('toggleLabel')}
                />
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              {subscribed ? t('statusEnabled') : t('statusDisabled')}
            </p>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void sendTest()}
              disabled={!subscribed || testing}
            >
              {testing ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <BellRing className="size-4" />
              )}
              {t('sendTest')}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
