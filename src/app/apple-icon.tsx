import { ImageResponse } from "next/og";

// iOS home-screen icon (Safari ignores manifest icons and uses
// apple-touch-icon). Next auto-injects <link rel="apple-touch-icon">.
export const runtime = "edge";
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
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
        }}
      >
        <span
          style={{
            color: "#ffffff",
            fontSize: 62,
            fontWeight: 800,
            letterSpacing: "-1px",
          }}
        >
          BDK
        </span>
      </div>
    ),
    { ...size },
  );
}
