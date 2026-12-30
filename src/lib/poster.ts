"use client";
// Draws the A4 poster on a canvas (so Cyrillic works with the page fonts) and wraps it in a PDF.

export interface PosterInfo {
  dormName: string;
  laundryName: string;
  url: string;
}

const W = 2480; // A4 at 300 dpi
const H = 3508;

export async function drawPoster({ dormName, laundryName, url }: PosterInfo): Promise<HTMLCanvasElement> {
  const { default: QRCode } = await import("qrcode");
  const css = getComputedStyle(document.documentElement);
  const display = css.getPropertyValue("--font-unbounded") || "sans-serif";
  const body = css.getPropertyValue("--font-golos") || "sans-serif";
  await Promise.all([document.fonts.load(`600 40px ${display}`, "Пральня Laundry"), document.fonts.load(`600 40px ${body}`, "Пральня Laundry")]);

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, W, H);
  c.textAlign = "center";

  /** Shrinks the font until the line fits the page. */
  const line = (text: string, y: number, size: number, font: string, color = "#10233a", max = W - 360) => {
    c.fillStyle = color;
    do c.font = `600 ${size}px ${font}`;
    while (c.measureText(text).width > max && (size -= 4) > 30);
    c.fillText(text, W / 2, y);
  };

  line("Пралка вільна?", 420, 210, display);
  line("Is a washer free?", 570, 96, body, "#4a5f75");

  // The code sits inside a machine door.
  const cy = 1640;
  c.lineWidth = 70;
  c.strokeStyle = "#1546d8";
  c.beginPath();
  c.arc(W / 2, cy, 890, 0, Math.PI * 2);
  c.stroke();
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" }).modules;
  const cell = Math.floor(1080 / qr.size);
  const x0 = Math.round(W / 2 - (cell * qr.size) / 2);
  const y0 = Math.round(cy - (cell * qr.size) / 2);
  c.fillStyle = "#000";
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) if (qr.get(y, x)) c.fillRect(x0 + x * cell, y0 + y * cell, cell, cell);
  }

  line("Наведи камеру: побачиш вільні машини й чергу", 2790, 92, body);
  line("Point your camera to see free machines and the queue", 2900, 72, body, "#4a5f75");
  line(url.replace(/^https?:\/\//, ""), 3080, 84, body, "#1546d8");
  line(`${laundryName} · ${dormName}`, 3290, 72, body);
  return canvas;
}

export async function downloadPoster(info: PosterInfo): Promise<void> {
  const [canvas, { jsPDF }] = await Promise.all([drawPoster(info), import("jspdf")]);
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  pdf.setProperties({ title: `DormLoop: ${info.laundryName}` });
  pdf.addImage(canvas, "PNG", 0, 0, 210, 297, undefined, "FAST");
  const code = info.url.split("/").pop();
  await pdf.save(`dormloop-${code}.pdf`, { returnPromise: true });
}
