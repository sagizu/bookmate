import { ImageResponse } from "next/og";

export const size = { width: 192, height: 192 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(145deg, #C75B42 0%, #9E3E28 100%)",
          borderRadius: 42,
        }}
      >
        <div
          style={{
            width: 112,
            height: 128,
            background: "#FAF7F2",
            borderRadius: 16,
            display: "flex",
            position: "relative",
            overflow: "hidden",
            boxShadow: "0 10px 24px rgba(0,0,0,0.22)",
          }}
        >
          <div style={{ width: 22, height: "100%", background: "#7C2D1B" }} />
          <div
            style={{
              position: "absolute",
              top: 0,
              right: 18,
              width: 24,
              height: 48,
              background: "#D98A2B",
              borderBottomLeftRadius: 6,
              borderBottomRightRadius: 6,
            }}
          />
          <div
            style={{
              position: "absolute",
              bottom: 28,
              right: 16,
              width: 56,
              height: 8,
              background: "#D8C9B8",
              borderRadius: 4,
            }}
          />
          <div
            style={{
              position: "absolute",
              bottom: 14,
              right: 16,
              width: 38,
              height: 8,
              background: "#E5DACB",
              borderRadius: 4,
            }}
          />
        </div>
      </div>
    ),
    { ...size }
  );
}
