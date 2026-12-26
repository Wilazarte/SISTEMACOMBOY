"use client";

// =====================================================================
// Impresión nítida de tickets (80 / 58 mm). Una impresora térmica imprime en blanco y negro a 203 dpi:
// si le llega un PDF con texto fino, grises y antialias, sale borroso. Aquí cada ticket se convierte en
// una imagen de blanco y negro al ancho exacto de la ticketera (puntos reales), sin grises, y se imprime 1:1.
// =====================================================================

/** Resolución de la mayoría de las ticketeras térmicas (203 dpi). */
export const DPI_TICKET = 203;
/** Umbral de blanco/negro: por debajo de este valor de gris, el punto sale negro. */
const UMBRAL = 160;

/** Puntos de ancho del ticket para un ancho en mm (80 mm ≈ 640 px, 58 mm ≈ 464 px). */
export const anchoTicketPx = (mm: number): number => Math.round((mm * DPI_TICKET) / 25.4);

/** Deja el canvas solo en blanco (255) y negro (0): sin grises ni bordes suaves. */
export function binarizar(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    const gris = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) * a + 255 * (1 - a);
    const v = gris < UMBRAL ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** Página 1 del PDF como PNG en blanco y negro, al ancho de puntos de la ticketera. */
export async function pngTicket(bytes: Uint8Array): Promise<{ url: string; wMm: number; hMm: number }> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.js", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const p = await doc.getPage(1);
  const base = p.getViewport({ scale: 1 });
  const MM = 72 / 25.4;
  const wMm = base.width / MM;
  const hMm = base.height / MM;
  const vp = p.getViewport({ scale: anchoTicketPx(wMm) / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Sin canvas para el ticket");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await p.render({ canvasContext: ctx, viewport: vp }).promise;
  binarizar(canvas);
  void doc.destroy();
  return { url: canvas.toDataURL("image/png"), wMm, hMm };
}

/** Imprime un ticket (PDF de una página) como imagen en blanco y negro, 1:1 con la ticketera. */
export async function imprimirTicketNitido(bytes: Uint8Array, nombre: string): Promise<void> {
  const { url, wMm, hMm } = await pngTicket(bytes);
  const titulo = nombre.replace(/[<>&"]/g, "");
  const html =
    "<!doctype html><html><head><meta charset=\"utf-8\"><title>" + titulo + "</title><style>" +
    `@page{size:${wMm.toFixed(2)}mm ${hMm.toFixed(2)}mm;margin:0}` +
    "html,body{margin:0;padding:0;background:#fff}" +
    `img{display:block;width:${wMm.toFixed(2)}mm;height:${hMm.toFixed(2)}mm;image-rendering:pixelated}` +
    "</style></head><body><img id=\"t\" src=\"" + url + "\"></body></html>";
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  f.srcdoc = html;
  f.onload = () => {
    const img = f.contentDocument?.getElementById("t") as HTMLImageElement | null;
    const imprimir = () => {
      try {
        f.contentWindow?.focus();
        f.contentWindow?.print();
      } catch {
        /* sin diálogo de impresión: se queda la imagen en el iframe */
      }
      setTimeout(() => f.remove(), 120_000);
    };
    if (!img || img.complete) imprimir();
    else img.onload = imprimir;
  };
  document.body.appendChild(f);
}
