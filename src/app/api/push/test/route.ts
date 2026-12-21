import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import {
  isPushConfigured,
  sendPushToUser,
} from "@/lib/notifications/push-server";

// Sends a test push to the caller's own subscribed devices. The client
// passes localized title/body so the notification matches the UI
// language; defaults are used when fields are missing.
export async function POST(request: Request) {
  let ctx;
  try {
    ctx = await requireRole("agent");
  } catch (err) {
    return toErrorResponse(err);
  }

  if (!isPushConfigured()) {
    return NextResponse.json({ error: "notConfigured" }, { status: 503 });
  }

  const body = await request.json().catch(() => null);
  const record = (body ?? {}) as Record<string, unknown>;
  const title =
    typeof record.title === "string" && record.title.trim()
      ? record.title.trim().slice(0, 120)
      : "wacrm";
  const text =
    typeof record.body === "string" && record.body.trim()
      ? record.body.trim().slice(0, 300)
      : "Test notification";

  const result = await sendPushToUser(ctx.userId, {
    title,
    body: text,
    url: "/",
    tag: "wacrm-test-notification",
  });
  return NextResponse.json(result);
}
