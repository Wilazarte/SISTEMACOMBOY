// Carta poder para recoger la placa de rodaje (trámite PLACA). Modelo AAP: carta poder según el
// numeral 115.1 del Art. 115° de la Ley N° 27444. Lista para firmar y con espacio para la huella.
// Se genera con jsPDF y se muestra con mostrarPDF (vista previa, regla del ERP).
import { jsPDF } from "jspdf";

/** Persona que recoge la placa: dato fijo de Williams. */
export const APODERADO_PLACA = { nombre: "WILLIAMS LAZARTE COLQUE", documento: "71050681" };

export interface DatosCartaPoder {
  placa?: string | null;
  clienteNombre: string;
  clienteDocumento: string;
  /** Fecha del trámite (se usa la de registro). */
  fecha: Date | string;
}

const MESES = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];

/** Fecha en hora de Lima como partes numéricas (AAAA-MM-DD). */
function partesLima(d: Date): { y: number; m: number; day: number } {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const [y, m, day] = s.split("-").map(Number);
  return { y, m, day };
}

export function generarCartaPoderPlaca(d: DatosCartaPoder): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210;
  const ML = 25; // margen izquierdo
  const MR = W - 25; // borde derecho
  const ancho = MR - ML;
  const fecha = d.fecha instanceof Date ? d.fecha : new Date(d.fecha);
  const f = partesLima(fecha);
  const placa = (d.placa ?? "").trim().toUpperCase();

  doc.setFont("times", "normal");
  doc.setTextColor(0, 0, 0);

  // Lugar y fecha (arriba a la derecha)
  doc.setFontSize(11);
  doc.text(`AREQUIPA, ${String(f.day).padStart(2, "0")} DE ${MESES[f.m - 1]} DEL ${f.y}.`, MR, 40, { align: "right" });

  // Título
  doc.setFont("times", "bold");
  doc.setFontSize(18);
  doc.text("CARTA PODER", W / 2, 60, { align: "center" });

  // Destinatario
  doc.setFont("times", "normal");
  doc.setFontSize(11);
  doc.text("Señores:", ML, 76);
  doc.setFont("times", "bold");
  doc.text("ASOCIACIÓN AUTOMOTRIZ DEL PERÚ", ML, 82);
  doc.setFont("times", "normal");
  doc.text("Presente. –", ML, 92);

  // Cuerpo (texto del modelo AAP)
  const cuerpo1 =
    "De conformidad con lo establecido en el numeral 115.1 del Art. 115° de la Ley del Procedimiento Administrativo General. Ley N° 27444, tengo a bien dirigirme a ustedes con el objeto de conferir PODER GENERAL para que, en representación de mi persona, Acciones y derechos, la persona que a continuación se menciona, pueda apersonarse a sus oficinas con el objeto ";
  const lineas1 = doc.splitTextToSize(cuerpo1, ancho - 10);
  let y = 104;
  doc.text(lineas1, ML + 10, y);
  y += lineas1.length * 5.5;

  // Línea en negrita con el N° de placa
  doc.setFont("times", "bold");
  const etiqueta = "RECOGER LA PLACA DE RODAJE N°: ";
  doc.text(etiqueta, ML, y);
  const xPlaca = ML + doc.getTextWidth(etiqueta);
  if (placa) {
    doc.text(placa, xPlaca, y);
  } else {
    doc.text("……………………………………", xPlaca, y);
  }
  doc.setLineWidth(0.2);
  const anchoPlaca = doc.getTextWidth(placa || "……………………………………");
  doc.line(xPlaca, y + 1, xPlaca + anchoPlaca, y + 1);
  y += 12;

  doc.setFont("times", "normal");
  doc.text("Los apoderados designados mediante la presente carta son los siguientes:", ML + 10, y);
  y += 6;

  // Tabla de apoderados
  const colNombre = 105;
  const filaH = 14;
  const xNombre = ML;
  const xDoc = ML + colNombre;
  const cabeceraH = 8;
  doc.setFillColor(225, 225, 225);
  doc.rect(xNombre, y, colNombre, cabeceraH, "FD");
  doc.rect(xDoc, y, ancho - colNombre, cabeceraH, "FD");
  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.text("Nombres y apellidos completos", xNombre + 2, y + 5.3);
  doc.text("N° del Documento identidad", xDoc + 2, y + 5.3);
  y += cabeceraH;
  doc.setFont("times", "normal");
  doc.setFontSize(11);
  for (const [i, fila] of [
    { n: APODERADO_PLACA.nombre, dni: APODERADO_PLACA.documento },
    { n: "", dni: "" },
  ].entries()) {
    doc.rect(xNombre, y, colNombre, filaH);
    doc.rect(xDoc, y, ancho - colNombre, filaH);
    doc.text(`${i + 1}.`, xNombre + 2, y + 5);
    if (fila.n) doc.text(fila.n, xNombre + 10, y + 9);
    if (fila.dni) doc.text(fila.dni, xDoc + 4, y + 9);
    y += filaH;
  }
  y += 12;

  doc.text("En consecuencia, agradeciéndoles por la atención prestada al presente otorgamiento de Facultades, quedo de ustedes.", ML + 10, y, {
    maxWidth: ancho - 10,
  });
  y += 12;
  doc.text("Atentamente.", ML, y);

  // Firma y huella
  const yFirma = 250;
  // Huella (izquierda)
  doc.setLineWidth(0.3);
  doc.rect(ML, yFirma - 22, 32, 40);
  doc.setFontSize(9);
  doc.text("Huella digital", ML + 16, yFirma + 22, { align: "center" });
  doc.text("(índice derecho)", ML + 16, yFirma + 26, { align: "center" });

  // Firma (derecha)
  const xFirma = 118;
  const xFinFirma = MR;
  doc.setFontSize(11);
  doc.text("Firma:", xFirma - 16, yFirma - 4);
  doc.line(xFirma, yFirma - 4, xFinFirma, yFirma - 4);
  doc.setFont("times", "bold");
  doc.text((d.clienteNombre || "").toUpperCase(), (xFirma + xFinFirma) / 2, yFirma + 2, { align: "center", maxWidth: xFinFirma - xFirma });
  doc.setFont("times", "normal");
  doc.text(`DNI N°: ${d.clienteDocumento || "……………………"}`, (xFirma + xFinFirma) / 2, yFirma + 7, { align: "center" });

  return doc;
}
