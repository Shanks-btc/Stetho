"use client";

import { useEffect, useState } from "react";

export interface ShareRow {
  metric: string;
  before: string;
  after: string;
  improved: boolean;
}

/** Draw a 1200×675 card (the size X and LinkedIn preview best). */
async function drawCard(device: string, rows: ShareRow[], url: string): Promise<Blob | null> {
  const W = 1200;
  const H = 675;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  if (!g) return null;
  try {
    await document.fonts.ready;
  } catch {
    /* fonts optional */
  }
  const sans = '"Manrope Variable", Manrope, system-ui, sans-serif';
  const mono = '"JetBrains Mono", ui-monospace, monospace';

  // background
  const bg = g.createRadialGradient(W * 0.78, H * 0.2, 40, W * 0.6, H * 0.5, W * 0.9);
  bg.addColorStop(0, "#1a5363");
  bg.addColorStop(0.45, "#0d2938");
  bg.addColorStop(1, "#071822");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // scanner rings
  g.save();
  g.translate(W - 150, 150);
  g.strokeStyle = "rgba(121,232,239,0.12)";
  g.lineWidth = 1;
  for (const r of [230, 180]) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = "rgba(143,244,249,0.55)";
  g.lineWidth = 8;
  g.shadowColor = "rgba(111,231,239,0.6)";
  g.shadowBlur = 24;
  g.beginPath();
  g.arc(0, 0, 130, 0, Math.PI * 2);
  g.stroke();
  g.shadowBlur = 0;
  g.strokeStyle = "#5fe0a2";
  g.lineWidth = 12;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.beginPath();
  g.moveTo(-48, 4);
  g.lineTo(-12, 40);
  g.lineTo(54, -34);
  g.stroke();
  g.restore();

  // logo
  g.save();
  g.translate(64, 64);
  g.strokeStyle = "#e7f3f7";
  g.lineWidth = 2.4;
  g.beginPath();
  g.arc(20, 20, 18, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = "#3fc7d3";
  g.lineJoin = "round";
  g.lineCap = "round";
  g.beginPath();
  const pts = [
    [7, 21],
    [14.5, 21],
    [17.5, 13],
    [22.5, 28.5],
    [25.5, 17.5],
    [27.5, 21],
    [33, 21],
  ];
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
  g.restore();
  g.fillStyle = "#ffffff";
  g.font = `600 30px ${sans}`;
  g.fillText("Stetho", 118, 95);

  // title
  g.fillStyle = "#79e8ef";
  g.font = `500 15px ${mono}`;
  g.fillText(`FIXED · ${device.toUpperCase().slice(0, 40)}`, 64, 170);
  g.fillStyle = "#ffffff";
  g.font = `300 64px ${sans}`;
  g.fillText("Measured, not guessed.", 64, 240);

  // rows
  const shown = rows.slice(0, 4);
  const top = 300;
  const rowH = 74;
  shown.forEach((r, i) => {
    const y = top + i * rowH;
    g.fillStyle = "rgba(255,255,255,0.06)";
    roundRect(g, 64, y, W - 128, rowH - 12, 14);
    g.fill();
    g.fillStyle = "rgba(220,238,244,0.65)";
    g.font = `500 15px ${mono}`;
    g.fillText(r.metric.toUpperCase(), 92, y + 38);
    g.textAlign = "right";
    g.fillStyle = "rgba(255,140,146,0.85)";
    g.font = `300 30px ${sans}`;
    const bx = W - 360;
    g.fillText(r.before, bx, y + 42);
    const bw = g.measureText(r.before).width;
    g.strokeStyle = "rgba(255,140,146,0.85)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(bx - bw, y + 32);
    g.lineTo(bx, y + 32);
    g.stroke();
    g.fillStyle = "rgba(255,255,255,0.35)";
    g.font = `400 26px ${sans}`;
    g.fillText("→", bx + 56, y + 41);
    g.fillStyle = r.improved ? "#5fe0a2" : "#e7f3f7";
    g.font = `400 36px ${sans}`;
    g.fillText(`${r.after}${r.improved ? " ✓" : ""}`, W - 92, y + 44);
    g.textAlign = "left";
  });

  // footer
  g.fillStyle = "rgba(220,238,244,0.6)";
  g.font = `400 18px ${sans}`;
  g.fillText("My laptop told the AI what was wrong. The AI built the fix.", 64, H - 44);
  g.textAlign = "right";
  g.fillStyle = "#79e8ef";
  g.font = `500 17px ${mono}`;
  g.fillText(url.replace(/^https?:\/\//, ""), W - 64, H - 44);
  g.textAlign = "left";

  return new Promise((res) => c.toBlob((b) => res(b), "image/png"));
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function ShareFix({ device, rows, url }: { device: string; rows: ShareRow[]; url: string }) {
  const [img, setImg] = useState<string>("");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [note, setNote] = useState("");
  const best = rows.find((r) => /temp/i.test(r.metric) && r.improved) ?? rows.find((r) => r.improved) ?? rows[0];
  const text = best
    ? `My laptop: ${best.metric.toLowerCase()} ${best.before} → ${best.after}. Stetho read the real sensors, built the fix as a screen, then measured it. Burn the chat. @openuidev`
    : "Stetho read my laptop's real sensors and fixed it with a screen, not a chat. @openuidev";

  useEffect(() => {
    let url2 = "";
    void drawCard(device, rows, url).then((b) => {
      if (!b) return;
      setBlob(b);
      url2 = URL.createObjectURL(b);
      setImg(url2);
    });
    return () => {
      if (url2) URL.revokeObjectURL(url2);
    };
  }, [device, rows, url]);

  async function share() {
    if (blob) {
      const file = new File([blob], "stetho-fix.png", { type: "image/png" });
      try {
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], text: `${text} ${url}` });
          return;
        }
      } catch {
        return; // cancelled
      }
    }
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`, "_blank", "noopener");
    setNote("Tip: download the card and attach it to your post.");
  }

  if (!rows.length) return null;
  return (
    <div className="share-fix">
      <div className="share-head">
        <span className="mono-label c-cyan">Share the proof</span>
        <span className="share-sub">A before-and-after card for X or LinkedIn</span>
      </div>
      {img ? <img src={img} alt={`Stetho fix card: ${best?.metric} ${best?.before} to ${best?.after}`} /> : <div className="share-ph" />}
      <div className="actions">
        <button className="btn primary" onClick={() => void share()}>
          Share my fix
        </button>
        {img && (
          <a className="btn ghost" href={img} download="stetho-fix.png">
            Download card
          </a>
        )}
      </div>
      {note && <p className="share-note">{note}</p>}
    </div>
  );
}
