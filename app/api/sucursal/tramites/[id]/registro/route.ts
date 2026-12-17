// PDF del registro de un trámite de Secocha (solo los que registró ese mismo usuario).
import { prisma } from "@/lib/erp-comercial/prisma";
import { generarRegistroTramitePDF } from "@/lib/erp-comercial/pdf-tramite";
import { esTipo } from "@/lib/erp-comercial/tramites";
import { SEDE_SECOCHA, secochaUsuario } from "@/lib/sucursal-tramites-servidor";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const u = await secochaUsuario();
  if (!u) return new Response("Sesión vencida o sin acceso a Secocha.", { status: 401 });
  const t = await prisma.tramite.findFirst({ where: { id: params.id, sede: SEDE_SECOCHA, creadoPor: u.usuario }, include: { cliente: true } });
  if (!t || !esTipo(t.tipo)) return new Response("No encontrado", { status: 404 });
  const pdf = await generarRegistroTramitePDF({
    codigo: t.codigo,
    tipo: t.tipo,
    estado: t.estado,
    creado: t.createdAt,
    sede: "Secocha",
    // Sin celular: es dato de Clientes de Arequipa y Secocha no lo ve
    cliente: { razonSocial: t.cliente.razonSocial, documento: t.cliente.documento },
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
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="Registro-${t.codigo}.pdf"`, "Cache-Control": "no-store" },
  });
}
