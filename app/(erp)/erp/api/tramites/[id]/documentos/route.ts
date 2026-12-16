// Subir PDF a un trámite. Solo PDF reales (firma %PDF-), máx. 4 MB (límite de Vercel).
// Un PDF nuevo del mismo tipo archiva el anterior como versión antigua: nunca se borra.
import { prisma } from "@/lib/erp-comercial/prisma";
import { handler, type Ctx } from "@/lib/erp-comercial/api";
import { auditar, exigirEditor, sha256 } from "@/lib/erp-comercial/portal";
import { MAX_PDF, TIPOS_DOCUMENTO } from "@/lib/erp-comercial/tramites";

export const POST = handler(async (req: Request, { params }: Ctx) => {
  const u = await exigirEditor();
  const t = await prisma.tramite.findUnique({ where: { id: params.id } });
  if (!t) throw new Error("Trámite no encontrado.");
  const form = await req.formData();
  const f = form.get("pdf");
  const tipo = String(form.get("tipo") ?? "");
  if (!(tipo in TIPOS_DOCUMENTO)) throw new Error("Elija el tipo de documento.");
  if (!(f instanceof File) || f.size === 0) throw new Error("No se recibió el archivo.");
  if (f.size > MAX_PDF) throw new Error("El PDF pesa más de 4 MB. Comprímalo antes de subirlo.");
  const buf = Buffer.from(await f.arrayBuffer());
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("Solo se aceptan archivos PDF reales.");
  const nombre = String(form.get("nombre") ?? "").trim().slice(0, 100) || TIPOS_DOCUMENTO[tipo];

  const doc = await prisma.$transaction(async (tx) => {
    const ultimo = await tx.tramiteDocumento.findFirst({ where: { tramiteId: t.id, tipo }, orderBy: { version: "desc" }, select: { version: true } });
    await tx.tramiteDocumento.updateMany({ where: { tramiteId: t.id, tipo, vigente: true }, data: { vigente: false } });
    const d = await tx.tramiteDocumento.create({
      data: { tramiteId: t.id, tipo, nombre, contenido: buf, sha256: sha256(buf), bytes: buf.length, version: (ultimo?.version ?? 0) + 1, subidoPor: u.nombre },
      select: { id: true, version: true },
    });
    await tx.tramite.update({ where: { id: t.id }, data: { updatedAt: new Date() } });
    return d;
  });
  await auditar(`equipo:${u.usuario}`, "documento_subido", `${t.codigo} ${tipo} v${doc.version}`);
  return { ok: true, version: doc.version };
});
