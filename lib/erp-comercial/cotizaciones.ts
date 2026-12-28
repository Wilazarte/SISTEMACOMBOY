// Funciones de cotizaciones del CRM, compartidas por las rutas /erp/api/cotizaciones y por la IA de WhatsApp.
import { prisma } from "./prisma";
import { calcularPrecio } from "./pricing";
import { enviarWhatsApp } from "./whatsapp";
import { generarCotizacionPDF, generarFichaPDF } from "./pdf";
import { renderPlantilla } from "./templates";
import { soles } from "./utils";

export interface ItemCotizacion { equipoId: string; cantidad: number }

/** Crea una cotizacion con precios calculados por las reglas del CRM (no acepta precios de quien llama). */
export async function crearCotizacion(clienteId: string, items: ItemCotizacion[], notas?: string | null) {
  const cliente = await prisma.cliente.findUniqueOrThrow({ where: { id: clienteId } });
  const validos = items.filter((i) => i.equipoId && Number(i.cantidad) > 0);
  if (!validos.length) throw new Error("Agrega al menos un equipo");
  const reglas = await prisma.reglaPrecio.findMany();
  const equipos = await prisma.equipo.findMany({ where: { id: { in: validos.map((i) => i.equipoId) }, activo: true } });
  const lineas = validos.map((i) => {
    const e = equipos.find((x) => x.id === i.equipoId);
    if (!e) throw new Error(`Equipo no disponible: ${i.equipoId}`);
    const r = calcularPrecio(e, reglas, { tipoCliente: cliente.tipoCliente, region: cliente.region, cantidad: Number(i.cantidad) });
    return { equipoId: e.id, cantidad: r.cantidad, precioLista: e.precioLista, precioUnitario: r.precioUnitario, costoUnitario: e.costoBase, subtotal: r.subtotal };
  });
  const total = lineas.reduce((s, l) => s + l.subtotal, 0);
  const costo = lineas.reduce((s, l) => s + l.costoUnitario * l.cantidad, 0);
  const ultimo = await prisma.cotizacion.findFirst({ orderBy: { numero: "desc" } });
  const cot = await prisma.cotizacion.create({
    data: { numero: (ultimo?.numero ?? 1000) + 1, clienteId: cliente.id, subtotal: total, total, costo, notas: notas || null, items: { create: lineas } },
  });
  if (cliente.etapa === "PROSPECTO") await prisma.cliente.update({ where: { id: cliente.id }, data: { etapa: "COTIZADO" } });
  return cot;
}

/** Envia por WhatsApp el PDF real de la cotizacion (+ texto y fichas de cada equipo, como antes). Queda registrado en el chat. */
export async function enviarCotizacionWA(cotizacionId: string, origen: "MANUAL" | "IA" = "MANUAL") {
  const cot = await prisma.cotizacion.findUniqueOrThrow({
    where: { id: cotizacionId },
    include: { cliente: { include: { vendedor: true } }, items: { include: { equipo: true } } },
  });
  const plantilla = await prisma.plantilla.findFirst({ where: { categoria: "COTIZACION" } });
  const detalle = cot.items.map((i) => `${i.cantidad} x ${i.equipo.nombre} (${soles(i.precioUnitario)} c/u)`).join("\n🔧 ");
  const vars = {
    nombre: cot.cliente.contacto.split(" ")[0], empresa: cot.cliente.razonSocial, equipo: detalle,
    precio: `${soles(cot.total)} (Cot. N° ${cot.numero})`, vendedor: cot.cliente.vendedor?.nombre ?? "COMBOY",
  };
  const texto = plantilla ? renderPlantilla(plantilla.contenido, vars) : `Cotizacion N° ${cot.numero}: ${soles(cot.total)}`;

  const msg = await enviarWhatsApp({ clienteId: cot.clienteId, texto, origen });
  if (msg.estado === "FALLIDO") throw new Error(msg.error || "No se pudo enviar");

  const pdfCot = await generarCotizacionPDF(cot);
  await enviarWhatsApp({
    clienteId: cot.clienteId, origen,
    media: { tipo: "document", url: `/erp/api/cotizaciones/${cot.id}/pdf`, buffer: pdfCot, mime: "application/pdf", filename: `Cotizacion-${cot.numero}.pdf` },
    texto: `Cotización N° ${cot.numero}`,
  });
  for (const it of cot.items) {
    const buffer = await generarFichaPDF(it.equipo, { precio: it.precioUnitario });
    await enviarWhatsApp({
      clienteId: cot.clienteId, origen,
      media: { tipo: "document", url: `/erp/api/equipos/${it.equipoId}/pdf?precio=${it.precioUnitario}`, buffer, mime: "application/pdf", filename: `Ficha-${it.equipo.codigo}.pdf` },
    });
  }
  await prisma.cliente.update({ where: { id: cot.clienteId }, data: { etapa: ["PROSPECTO"].includes(cot.cliente.etapa) ? "COTIZADO" : undefined } });
  return prisma.cotizacion.update({ where: { id: cot.id }, data: { estado: cot.estado === "BORRADOR" ? "ENVIADA" : cot.estado } });
}
