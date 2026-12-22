import { NextResponse } from "next/server";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/automations/admin-client";
import { parsePushSubscriptionInput } from "@/lib/notifications/push";

// Device-scoped Web Push subscription for the signed-in user.
// POST upserts (re-subscribing the same browser re-binds it to the
// current user); DELETE removes it on opt-out.

export async function POST(request: Request) {
  let ctx;
  try {
    ctx = await getCurrentAccount();
  } catch (err) {
    return toErrorResponse(err);
  }

  const body = await request.json().catch(() => null);
  const parsed = parsePushSubscriptionInput(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const userAgent = request.headers.get("user-agent")?.slice(0, 300) ?? null;
  const { error } = await supabaseAdmin()
    .from("push_subscriptions")
    .upsert(
      {
        user_id: ctx.userId,
        endpoint: parsed.value.endpoint,
        p256dh: parsed.value.p256dh,
        auth: parsed.value.auth,
        user_agent: userAgent,
      },
      { onConflict: "endpoint" },
    );
  if (error) {
    console.error("[push/subscribe] upsert failed:", error.message);
    return NextResponse.json({ error: "subscribeFailed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  let ctx;
  try {
    ctx = await getCurrentAccount();
  } catch (err) {
    return toErrorResponse(err);
  }

  const body = await request.json().catch(() => null);
  const endpoint =
    body && typeof (body as Record<string, unknown>).endpoint === "string"
      ? ((body as Record<string, unknown>).endpoint as string).trim()
      : "";
  if (!endpoint) {
    return NextResponse.json({ error: "invalidEndpoint" }, { status: 400 });
  }

  const { error } = await supabaseAdmin()
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", endpoint)
    .eq("user_id", ctx.userId);
  if (error) {
    console.error("[push/subscribe] delete failed:", error.message);
    return NextResponse.json({ error: "unsubscribeFailed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
