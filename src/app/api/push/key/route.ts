import { NextResponse } from "next/server";
import { getVapidPublicKey } from "@/lib/notifications/push-server";

// Public half of the VAPID key pair, so the client can subscribe
// without baking NEXT_PUBLIC_* values into the image at build time.
export async function GET() {
  return NextResponse.json({ publicKey: getVapidPublicKey() });
}
