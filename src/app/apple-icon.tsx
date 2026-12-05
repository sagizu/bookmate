import { ImageResponse } from "next/og";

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
          background: "linear-gradient(145deg, #C75B42 0%, #9E3E28 100%)",
        }}
      >
        <div
          style={{
            width: 104,
            height: 120,
            background: "#FAF7F2",
            borderRadius: 14,
            display: "flex",
            position: "relative",
            overflow: "hidden",
          }}
        >
          <div style={{ width: 20, height: "100%", background: "#7C2D1B" }} />
          <div
            style={{
              position: "absolute",
              top: 0,
              right: 16,
              width: 22,
              height: 44,
              background: "#D98A2B",
              borderBottomLeftRadius: 5,
              borderBottomRightRadius: 5,
            }}
          />
        </div>
      </div>
    ),
    { ...size }
  );
}
