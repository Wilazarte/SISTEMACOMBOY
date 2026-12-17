// Registro del trámite en PDF (descarga desde la ficha del trámite).
import { prisma } from "@/lib/erp-comercial/prisma";
import { exigirEditor } from "@/lib/erp-comercial/portal";
import { generarRegistroTramitePDF } from "@/lib/erp-comercial/pdf-tramite";
import { esTipo } from "@/lib/erp-comercial/tramites";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    await exigirEditor();
  } catch {
    return new Response("Sesión vencida: vuelva a iniciar sesión.", { status: 401 });
  }
  const t = await prisma.tramite.findUnique({ where: { id: params.id }, include: { cliente: true } });
  if (!t || !esTipo(t.tipo)) return new Response("No encontrado", { status: 404 });
  const pdf = await generarRegistroTramitePDF({
    codigo: t.codigo,
    tipo: t.tipo,
    estado: t.estado,
    creado: t.createdAt,
    sede: t.sede,
    cliente: { razonSocial: t.cliente.razonSocial, documento: t.cliente.documento, telefono: t.cliente.telefono },
    categoria: t.categoria,
    concesionario: t.concesionario,
    modelo: t.modelo,
    color: t.color,
    anioFabricacion: t.anioFabricacion,
    vehiculo: t.vehiculo,
    motor: t.motor,
    serie: t.serie,
    serieChasis: t.serieChasis,
    vin: t.vin,
    placa: t.placa,
    dua: t.dua,
    itemAduanas: t.itemAduanas,
    boletaNumero: t.boletaNumero,
    nota: t.nota,
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Registro-${t.codigo}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
