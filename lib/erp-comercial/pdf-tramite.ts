// Registro de trámite vehicular (TIVe / placa) en PDF. Mismo estilo que la ficha técnica (lib/erp-comercial/pdf.ts):
// pdf-lib con fuentes estándar Helvetica. Sin fs: sirve en el servidor sin dependencias nativas.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { TIPOS_TRAMITE, esTipo, CATEGORIAS } from "./tramites";

export interface DatosRegistroTramite {
  codigo: string;
  tipo: string;
  estado: string;
  creado: Date;
  sede: string;
  cliente: { razonSocial: string; documento: string; telefono?: string };
  categoria: string;
  concesionario: string;
  marcaVehiculo: string;
  modelo: string;
  color: string;
  anioFabricacion: string;
  vehiculo: string;
  motor: string;
  serie: string;
  serieChasis: string;
  vin: string;
  placa: string;
  dua: string;
  itemAduanas: string;
  boletaNumero: string;
  nota: string;
}

const AZUL = rgb(0.09, 0.32, 0.62);
const GRIS = rgb(0.35, 0.35, 0.38);
const NEGRO = rgb(0.1, 0.1, 0.12);
const LINEA = rgb(0.85, 0.85, 0.87);

// Las fuentes estándar usan WinAnsi: quitamos caracteres no soportados
const safe = (s: string) => (s ?? "").replace(/[^\x20-\x7E\xA0-\xFF–—•€]/g, "");

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = safe(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(test, size) > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines.length ? lines : ["—"];
}

const fechaCorta = (d: Date) =>
  d.toLocaleDateString("es-PE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Lima" });

/** Pares etiqueta/valor de una sección del registro. Valores vacíos se muestran como "—". */
function seccionesRegistro(d: DatosRegistroTramite): { titulo: string; filas: [string, string][] }[] {
  const t = esTipo(d.tipo) ? TIPOS_TRAMITE[d.tipo] : undefined;
  return [
    {
      titulo: "Trámite",
      filas: [
        ["Código", d.codigo],
        ["Tipo", t ? `${t.titulo} · ${t.nombre}` : d.tipo],
        ["Estado", d.estado],
        ["Sede", d.sede || "Arequipa"],
        ["Fecha de registro", fechaCorta(d.creado)],
      ],
    },
    {
      titulo: "Cliente",
      filas: [
        ["Nombres y apellidos", d.cliente.razonSocial],
        ["DNI", d.cliente.documento],
        ["Celular", d.cliente.telefono ?? ""],
      ],
    },
    {
      titulo: "Vehículo",
      filas: [
        ["Tipo de vehículo", CATEGORIAS[d.categoria] ?? d.categoria],
        ["Marca", d.marcaVehiculo || d.concesionario],
        ["Modelo", d.modelo],
        ["Cilindrada y color", d.vehiculo],
        ["Color", d.color],
        ["Año de fabricación", d.anioFabricacion],
        ["N.° de motor", d.motor],
        ["N.° de serie", d.serie],
        ["N.° de serie de chasis", d.serieChasis],
        ["VIN", d.vin],
        ["Placa", d.placa],
      ],
    },
    {
      titulo: "Aduanas y venta",
      filas: [
        ["DUA", d.dua],
        ["Ítem de aduanas", d.itemAduanas],
        ["Boleta de venta", d.boletaNumero],
      ],
    },
  ];
}

export async function generarRegistroTramitePDF(d: DatosRegistroTramite): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Registro de trámite ${safe(d.codigo)}`);
  pdf.setAuthor("COMBOY");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const M = 48;
  const LIMITE = 90; // y mínimo antes de pasar a una página nueva (deja el pie)
  let page: PDFPage = pdf.addPage([595.28, 841.89]); // A4
  const { width, height } = page.getSize();
  let y = 0;

  const cabecera = () => {
    page.drawRectangle({ x: 0, y: height - 90, width, height: 90, color: AZUL });
    page.drawText("COMBOY", { x: M, y: height - 52, size: 26, font: bold, color: rgb(1, 1, 1) });
    const titulo = "REGISTRO DE TRÁMITE";
    page.drawText(titulo, { x: width - M - bold.widthOfTextAtSize(titulo, 12), y: height - 48, size: 12, font: bold, color: rgb(1, 1, 1) });
    page.drawText(safe(d.codigo), { x: width - M - font.widthOfTextAtSize(safe(d.codigo), 10), y: height - 64, size: 10, font, color: rgb(0.85, 0.9, 1) });
    y = height - 130;
  };
  // Aire para un bloque de altura `need`; si no cabe, pasa a una página nueva (sin cabecera, con el mismo margen)
  const asegurar = (need: number) => {
    if (y - need >= LIMITE) return;
    page = pdf.addPage([595.28, 841.89]);
    y = height - M;
  };
  cabecera();

  for (const sec of seccionesRegistro(d)) {
    asegurar(40);
    page.drawText(safe(sec.titulo.toUpperCase()), { x: M, y, size: 11, font: bold, color: AZUL });
    y -= 6;
    page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 0.6, color: LINEA });
    y -= 16;
    for (const [etq, val] of sec.filas) {
      const lineas = wrap(val || "—", font, 10, width - M * 2 - 190);
      asegurar(lineas.length * 13 + 4);
      page.drawText(safe(etq), { x: M, y, size: 10, font: bold, color: GRIS });
      lineas.forEach((l, i) => page.drawText(l, { x: M + 190, y: y - i * 13, size: 10, font, color: NEGRO }));
      y -= lineas.length * 13 + 4;
    }
    y -= 14;
  }

  if (d.nota.trim()) {
    asegurar(30);
    page.drawText("NOTA", { x: M, y, size: 11, font: bold, color: AZUL });
    y -= 16;
    for (const l of wrap(d.nota, font, 10, width - M * 2)) {
      asegurar(13);
      page.drawText(l, { x: M, y, size: 10, font, color: NEGRO });
      y -= 13;
    }
  }

  // Pie en cada página: aviso de que el registro no reemplaza a SUNARP
  for (const p of pdf.getPages()) {
    p.drawLine({ start: { x: M, y: 70 }, end: { x: width - M, y: 70 }, thickness: 0.6, color: LINEA });
    p.drawText("Documento de registro interno. No reemplaza la tarjeta de propiedad ni la inscripción en SUNARP.", {
      x: M,
      y: 56,
      size: 8,
      font,
      color: GRIS,
    });
  }

  return Buffer.from(await pdf.save());
}
