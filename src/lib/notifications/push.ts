import type { ContentType } from "@/types";
import {
  buildNotificationContent,
  pickContactDisplayName,
  type NotifiableMessage,
} from "./browser-notify";

/**
 * Pure helpers for Web Push (service-worker delivered notifications).
 * Free of server imports and browser globals (except the base64 helper,
 * guarded for SSR) so both the server sender and client subscribe flow
 * share one definition and stay unit-testable.
 */

export interface PushPayload {
  title: string;
  body: string;
  /** In-app path opened on click. */
  url: string;
  /** Collapse key: one notification per conversation on the device. */
  tag?: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export type ParsePushSubscriptionResult =
  | { ok: true; value: PushSubscriptionInput }
  | { ok: false; error: string };

const MAX_ENDPOINT_LENGTH = 2048;
const MAX_KEY_LENGTH = 256;
const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;

/**
 * Validate a PushSubscription.toJSON()-shaped object posted from the
 * client. Endpoint must be an https URL; keys must be non-empty
 * base64url strings.
 */
export function parsePushSubscriptionInput(
  body: unknown,
): ParsePushSubscriptionResult {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "invalidBody" };
  }
  const record = body as Record<string, unknown>;
  const endpoint = typeof record.endpoint === "string" ? record.endpoint.trim() : "";
  if (
    !endpoint ||
    endpoint.length > MAX_ENDPOINT_LENGTH ||
    !endpoint.startsWith("https://")
  ) {
    return { ok: false, error: "invalidEndpoint" };
  }
  const keys =
    record.keys && typeof record.keys === "object"
      ? (record.keys as Record<string, unknown>)
      : null;
  if (!keys) return { ok: false, error: "invalidKeys" };

  const p256dh = typeof keys.p256dh === "string" ? keys.p256dh.trim() : "";
  const auth = typeof keys.auth === "string" ? keys.auth.trim() : "";
  for (const key of [p256dh, auth]) {
    if (
      !key ||
      key.length > MAX_KEY_LENGTH ||
      !BASE64URL_RE.test(key)
    ) {
      return { ok: false, error: "invalidKeys" };
    }
  }
  return { ok: true, value: { endpoint, p256dh, auth } };
}

/** Deep link opened when the notification is tapped. */
export function pushConversationUrl(conversationId: string): string {
  return `/inbox?c=${encodeURIComponent(conversationId)}`;
}

/**
 * Push payload for a new inbound customer message. Mirrors the wording
 * used by the in-tab browser notifications (contact name as title,
 * text or media descriptor as body).
 */
export function buildInboundPushPayload(input: {
  conversationId: string;
  contact: {
    name?: string | null;
    wa_username?: string | null;
    phone?: string | null;
  } | null;
  contentType: ContentType;
  contentText?: string | null;
  labels?: Parameters<typeof buildNotificationContent>[2];
}): PushPayload {
  const msg: NotifiableMessage = {
    id: "",
    conversation_id: input.conversationId,
    sender_type: "customer",
    content_type: input.contentType,
    content_text: input.contentText ?? null,
  };
  const { title, body } = buildNotificationContent(
    msg,
    pickContactDisplayName(input.contact),
    input.labels,
  );
  return {
    title,
    body,
    url: pushConversationUrl(input.conversationId),
    tag: input.conversationId,
  };
}

/** Decode a base64url VAPID public key for PushManager.subscribe(). */
export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
