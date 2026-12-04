import fs from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { cardMoney, money } from "@/lib/collection";
import { loadShared } from "./data";

// The link preview for a shared opening (iMessage, Discord, X): the product, the date, the total and the best three
// cards fanned out on the right. Cards whose picture won't load are left out.
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Cards pulled, on TCG Boogie";

const LIME = "#d3ff66";
// Fixed paths (not a variable), so the build only bundles these two files. The server may run from the repo root
// (web/...) or from web itself.
const readBold = () => fs.readFile(path.join(process.cwd(), "lib/fonts/space-grotesk-latin-700-normal.woff"))
  .catch(() => fs.readFile(path.join(process.cwd(), "web/lib/fonts/space-grotesk-latin-700-normal.woff")));
const readMedium = () => fs.readFile(path.join(process.cwd(), "lib/fonts/space-grotesk-latin-500-normal.woff"))
  .catch(() => fs.readFile(path.join(process.cwd(), "web/lib/fonts/space-grotesk-latin-500-normal.woff")));

async function picture(url) {
  if (!url) return null;
  try {
    const r = await fetch(url.replace(/_in_\d+x\d+\./, "_in_800x800."), { signal: AbortSignal.timeout(5000) });
    const ok = r.ok ? r : await fetch(url, { signal: AbortSignal.timeout(5000) });
    const type = ok.headers.get("content-type") || "";
    if (!ok.ok || !/^image\/(jpeg|png)/.test(type)) return null;
    return `data:${type};base64,${Buffer.from(await ok.arrayBuffer()).toString("base64")}`;
  } catch { return null; }
}

export default async function Image({ params }) {
  const { token } = await params;
  const [o, bold, medium] = await Promise.all([
    loadShared(token), readBold(), readMedium(),
  ]);
  const fonts = [{ name: "SG", data: bold, weight: 700 }, { name: "SG", data: medium, weight: 500 }];
  if (!o) {
    return new ImageResponse(<div style={{ display: "flex", width: "100%", height: "100%", background: "#0b0e12", color: "#fff", alignItems: "center", justifyContent: "center", fontSize: 60, fontFamily: "SG" }}>TCG Boogie</div>, { ...size, fonts });
  }
  const pics = (await Promise.all(o.cards.slice(0, 6).map((c) => picture(c.image)))).filter(Boolean).slice(0, 3);
  const fan = [
    [{ left: 135, top: 120, rot: 0 }],
    [{ left: 70, top: 135, rot: -7 }, { left: 220, top: 115, rot: 6 }],
    [{ left: 15, top: 150, rot: -12 }, { left: 140, top: 100, rot: 0 }, { left: 265, top: 150, rot: 12 }],
  ][Math.max(0, pics.length - 1)];
  // [picture, position], drawn back to front: the best card last, so it sits on top (in the middle when there are three).
  const order = [[], [[0, 0]], [[1, 0], [0, 1]], [[1, 0], [2, 2], [0, 1]]][pics.length];

  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", fontFamily: "SG", color: "#f4f5ef",
      background: "radial-gradient(circle at 78% 45%, #2a3a12 0%, #121a0c 35%, #0b0e12 70%)" }}>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 0 0 70px", width: 640 }}>
        <div style={{ display: "flex", fontSize: 26, color: LIME, fontWeight: 700, letterSpacing: 3, textTransform: "uppercase" }}>{`${o.who}'s pulls`}</div>
        <div style={{ display: "flex", fontSize: o.title.length > 28 ? 58 : 72, fontWeight: 700, lineHeight: 1.05, marginTop: 14 }}>{o.title}</div>
        <div style={{ display: "flex", fontSize: 30, color: "#a8b1bd", marginTop: 18, fontWeight: 500 }}>{o.date}</div>
        {o.count > 0 && (
          <div style={{ display: "flex", marginTop: 40, gap: 46 }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 58, fontWeight: 700, color: LIME }}>{money(o.value, o.value >= 1000 ? 0 : 2)}</span>
              <span style={{ fontSize: 24, color: "#a8b1bd" }}>total value</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 58, fontWeight: 700 }}>{String(o.count)}</span>
              <span style={{ fontSize: 24, color: "#a8b1bd" }}>{o.count === 1 ? "card" : "cards"}</span>
            </div>
          </div>
        )}
        {o.cards[0]?.unitValue ? (
          <div style={{ display: "flex", fontSize: 26, marginTop: 28, color: "#d7dde5" }}>{`Best pull: ${o.short(o.cards[0].name)} · ${cardMoney(o.cards[0].unitValue)}`}</div>
        ) : null}
        <div style={{ display: "flex", fontSize: 24, marginTop: "auto", marginBottom: 44, color: "#6e7c8c", fontWeight: 700 }}>tcgboogie.com</div>
      </div>
      <div style={{ display: "flex", position: "relative", width: 560, height: 630 }}>
        {order.map(([i, at]) => {
          const f = fan[at];
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={pics[i]} width={270} height={377} alt=""
              style={{ position: "absolute", left: f.left, top: f.top, transform: `rotate(${f.rot}deg)`, borderRadius: 16, boxShadow: "0 20px 50px rgba(0,0,0,0.6)" }} />
          );
        })}
      </div>
    </div>,
    { ...size, fonts },
  );
}
