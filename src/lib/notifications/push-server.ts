import webpush from "web-push";
import { supabaseAdmin } from "@/lib/automations/admin-client";
import type { PushPayload } from "./push";

/**
 * Server-side Web Push sender. Credentials come from the environment:
 *
 *   VAPID_SUBJECT       mailto:o https:// contacto para Meta/push services
 *   VAPID_PUBLIC_KEY    clave pública (base64url, 65 bytes)
 *   VAPID_PRIVATE_KEY   clave privada (base64url, 32 bytes)
 *
 * Generate a pair with `npx web-push generate-vapid-keys`.
 *
 * When the vars are missing every sender is a silent no-op — tests and
 * local dev without keys keep working, and the webhook never fails
 * because push is unconfigured.
 */

export function isPushConfigured(): boolean {
  return Boolean(
    process.env.VAPID_PUBLIC_KEY?.trim() &&
      process.env.VAPID_PRIVATE_KEY?.trim() &&
      process.env.VAPID_SUBJECT?.trim(),
  );
}

export function getVapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null;
}

let vapidReady = false;

function configureVapid(): boolean {
  if (vapidReady) return true;
  if (!isPushConfigured()) return false;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT!.trim(),
    process.env.VAPID_PUBLIC_KEY!.trim(),
    process.env.VAPID_PRIVATE_KEY!.trim(),
  );
  vapidReady = true;
  return true;
}

interface StoredSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushSendResult {
  sent: number;
  failed: number;
  removed: number;
}

async function sendToSubscriptions(
  subscriptions: StoredSubscription[],
  payload: PushPayload,
): Promise<PushSendResult> {
  const result: PushSendResult = { sent: 0, failed: 0, removed: 0 };
  if (subscriptions.length === 0) return result;
  if (!configureVapid()) return result;

  const body = JSON.stringify(payload);
  const expiredIds: string[] = [];

  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          body,
          { TTL: 3600, urgency: "high", timeout: 5000 },
        );
        result.sent += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          // Subscription is gone (browser uninstalled / permission reset).
          expiredIds.push(sub.id);
        } else {
          result.failed += 1;
          console.error(
            "[push] send failed:",
            statusCode ?? "",
            (err as Error).message,
          );
        }
      }
    }),
  );

  if (expiredIds.length > 0) {
    const { error } = await supabaseAdmin()
      .from("push_subscriptions")
      .delete()
      .in("id", expiredIds);
    if (error) {
      console.error("[push] failed to prune expired subscriptions:", error.message);
    } else {
      result.removed = expiredIds.length;
    }
  }

  return result;
}

/** Send a push to every device subscribed by one user. */
export async function sendPushToUser(
  userId: string,
  payload: PushPayload,
): Promise<PushSendResult> {
  if (!isPushConfigured()) return { sent: 0, failed: 0, removed: 0 };
  const { data, error } = await supabaseAdmin()
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", userId);
  if (error) {
    console.error("[push] subscription lookup failed:", error.message);
    return { sent: 0, failed: 0, removed: 0 };
  }
  return sendToSubscriptions((data ?? []) as StoredSubscription[], payload);
}

/** Send a push to every member of an account. */
export async function sendPushToAccount(
  accountId: string,
  payload: PushPayload,
): Promise<PushSendResult> {
  if (!isPushConfigured()) return { sent: 0, failed: 0, removed: 0 };
  const { data: members, error } = await supabaseAdmin()
    .from("profiles")
    .select("user_id")
    .eq("account_id", accountId);
  if (error) {
    console.error("[push] member lookup failed:", error.message);
    return { sent: 0, failed: 0, removed: 0 };
  }
  const userIds = (members ?? [])
    .map((row) => (row as { user_id?: string }).user_id)
    .filter((id): id is string => Boolean(id));
  if (userIds.length === 0) return { sent: 0, failed: 0, removed: 0 };

  const { data, error: subError } = await supabaseAdmin()
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .in("user_id", userIds);
  if (subError) {
    console.error("[push] subscription lookup failed:", subError.message);
    return { sent: 0, failed: 0, removed: 0 };
  }
  return sendToSubscriptions((data ?? []) as StoredSubscription[], payload);
}
