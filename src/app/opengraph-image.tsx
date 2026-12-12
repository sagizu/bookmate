import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "BookMate — המדף החכם לקוראים בעברית";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background:
            "linear-gradient(135deg, #FAF7F2 0%, #F4ECE1 55%, #EDE1D2 100%)",
          padding: "56px 68px",
          fontFamily: "Georgia, serif",
          color: "#231F1D",
          position: "relative",
        }}
      >
        {/* Top Row: Brand Mark + Decorative Book Spines */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "20px" }}>
            <div
              style={{
                width: "76px",
                height: "76px",
                borderRadius: "22px",
                background: "linear-gradient(135deg, #C75B42 0%, #9E3E28 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 12px 30px rgba(184, 80, 56, 0.28)",
                color: "#FFFFFF",
                fontSize: "40px",
                fontWeight: 700,
              }}
            >
              B
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span
                style={{
                  fontSize: "52px",
                  fontWeight: 700,
                  letterSpacing: "-0.02em",
                  lineHeight: 1,
                }}
              >
                BookMate
              </span>
              <span
                style={{
                  fontSize: "20px",
                  color: "#6C6259",
                  marginTop: "6px",
                  fontFamily: "sans-serif",
                }}
              >
                bookmate-il.vercel.app
              </span>
            </div>
          </div>

          {/* Stylized Shelf Spines */}
          <div style={{ display: "flex", alignItems: "flex-end", gap: "10px" }}>
            <div
              style={{
                width: "26px",
                height: "92px",
                borderRadius: "8px",
                background: "#B85038",
              }}
            />
            <div
              style={{
                width: "30px",
                height: "112px",
                borderRadius: "8px",
                background: "#285D4D",
              }}
            />
            <div
              style={{
                width: "24px",
                height: "84px",
                borderRadius: "8px",
                background: "#D98A2B",
              }}
            />
            <div
              style={{
                width: "28px",
                height: "104px",
                borderRadius: "8px",
                background: "#231F1D",
              }}
            />
          </div>
        </div>

        {/* Center Headline */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            marginTop: "10px",
          }}
        >
          <div
            style={{
              fontSize: "56px",
              fontWeight: 700,
              lineHeight: 1.15,
              color: "#231F1D",
            }}
          >
            Your Smart Hebrew Reading Shelf
          </div>
          <div
            style={{
              fontSize: "26px",
              color: "#524942",
              fontFamily: "sans-serif",
              lineHeight: 1.4,
            }}
          >
            Personal AI picks · Live Libby availability · Bookstore barcode scanner
          </div>
        </div>

        {/* Bottom Feature Pills */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "16px",
            fontFamily: "sans-serif",
          }}
        >
          <div
            style={{
              padding: "12px 24px",
              borderRadius: "999px",
              background: "#B85038",
              color: "#FFFFFF",
              fontSize: "20px",
              fontWeight: 600,
            }}
          >
            Personal AI Picks
          </div>
          <div
            style={{
              padding: "12px 24px",
              borderRadius: "999px",
              background: "#285D4D",
              color: "#FFFFFF",
              fontSize: "20px",
              fontWeight: 600,
            }}
          >
            Live Libby Check
          </div>
          <div
            style={{
              padding: "12px 24px",
              borderRadius: "999px",
              background: "#FFFFFF",
              border: "2px solid #DED3C3",
              color: "#231F1D",
              fontSize: "20px",
              fontWeight: 600,
            }}
          >
            ISBN &amp; Danacode Scan
          </div>
          <div
            style={{
              marginLeft: "auto",
              fontSize: "20px",
              fontWeight: 700,
              color: "#285D4D",
            }}
          >
            100% Free
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
