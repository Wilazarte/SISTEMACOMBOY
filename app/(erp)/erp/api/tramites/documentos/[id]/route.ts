// Ver un PDF desde el ERP (queda en auditoría) y archivar / restaurar una versión.
import { prisma } from "@/lib/erp-comercial/prisma";
import { handler, type Ctx } from "@/lib/erp-comercial/api";
import { auditar, exigirEditor, igualSeguro, sha256, usuarioEquipo } from "@/lib/erp-comercial/portal";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: Ctx) {
  const u = await usuarioEquipo();
  if (!u) return new Response("Sesión vencida", { status: 401 });
  const d = await prisma.tramiteDocumento.findUnique({ where: { id: params.id }, include: { tramite: { select: { codigo: true } } } });
  if (!d) return new Response("No encontrado", { status: 404 });
  const buf = Buffer.from(d.contenido);
  const integro = igualSeguro(sha256(buf), d.sha256);
  await auditar(`equipo:${u.usuario}`, integro ? "documento_visto" : "ALERTA_integridad", `${d.tramite.codigo} doc ${d.id}`);
  if (!integro) return new Response("ALERTA: el documento fue alterado. Restaure desde el respaldo.", { status: 500 });
  return new Response(buf, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${d.tramite.codigo}-${d.tipo}-v${d.version}.pdf"`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

export const PATCH = handler(async (req: Request, { params }: Ctx) => {
  const u = await exigirEditor();
  const { vigente } = (await req.json()) as { vigente?: boolean };
  const d = await prisma.tramiteDocumento.findUnique({ where: { id: params.id }, select: { id: true, tipo: true, tramiteId: true, tramite: { select: { codigo: true } } } });
  if (!d) throw new Error("Documento no encontrado.");
  await prisma.$transaction([
    ...(vigente ? [prisma.tramiteDocumento.updateMany({ where: { tramiteId: d.tramiteId, tipo: d.tipo }, data: { vigente: false } })] : []),
    prisma.tramiteDocumento.update({ where: { id: d.id }, data: { vigente: !!vigente } }),
  ]);
  await auditar(`equipo:${u.usuario}`, vigente ? "documento_restaurado" : "documento_archivado", `${d.tramite.codigo} doc ${d.id}`);
  return { ok: true };
});
