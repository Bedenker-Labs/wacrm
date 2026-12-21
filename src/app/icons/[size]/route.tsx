import { ImageResponse } from "next/og";

// Installable-app icons (manifest 192/512). Same Bedenker mark as
// src/app/icon.tsx, rendered at the requested square size.
export const runtime = "edge";

const SIZES = new Set([180, 192, 512]);

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const { size } = await params;
  const px = Number(size);
  if (!SIZES.has(px)) {
    return new Response("Not found", { status: 404 });
  }
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#000000",
          borderRadius: Math.round(px * 0.18),
        }}
      >
        <span
          style={{
            color: "#ffffff",
            fontSize: Math.round(px * 0.34),
            fontWeight: 800,
            letterSpacing: "-0.5px",
          }}
        >
          BDK
        </span>
      </div>
    ),
    { width: px, height: px },
  );
}
