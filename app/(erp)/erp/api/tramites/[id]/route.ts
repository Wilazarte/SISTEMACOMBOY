// Cambiar estado (con aviso SMS opcional), editar datos del vehículo, archivar / restaurar.
import { prisma } from "@/lib/erp-comercial/prisma";
import { handler, type Ctx } from "@/lib/erp-comercial/api";
import { auditar, enviarSms, exigirEditor, sinTildes } from "@/lib/erp-comercial/portal";
import { CATEGORIAS, camposRegistro, celularPeru, esTipo, estadoLabel, estadoValido } from "@/lib/erp-comercial/tramites";

const txt = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export const PATCH = handler(async (req: Request, { params }: Ctx) => {
  const u = await exigirEditor();
  const actor = `equipo:${u.usuario}`;
  const b = (await req.json()) as Record<string, unknown>;
  const t = await prisma.tramite.findUnique({ where: { id: params.id }, include: { cliente: true } });
  if (!t || !esTipo(t.tipo)) throw new Error("Trámite no encontrado.");

  if (b.accion === "estado") {
    const estado = txt(b.estado, 20);
    if (!estadoValido(t.tipo, estado)) throw new Error("Estado no válido.");
    const nota = txt(b.nota, 300);
    await prisma.tramite.update({ where: { id: t.id }, data: { estado, historial: { create: { estado, nota, usuario: u.nombre } } } });
    await auditar(actor, "estado_cambiado", `${t.codigo}: ${t.estado} -> ${estado}`);
    let sms: string | null = null;
    if (b.avisar) {
      const cel = celularPeru(t.cliente.telefono);
      if (!cel) sms = "El cliente no tiene un celular válido: no se envió SMS.";
      else {
        const ok = await enviarSms(cel, sinTildes(`COMBOY VID: su tramite ${t.codigo} ahora esta: ${estadoLabel(t.tipo, estado)}. Detalles en comboyvid.com/clientes`), actor);
        sms = ok ? "Se avisó al cliente por SMS." : "No se pudo enviar el SMS.";
        await auditar(actor, ok ? "sms_aviso_estado" : "sms_fallo", t.codigo);
      }
    }
    return { ok: true, sms };
  }

  if (b.accion === "datos") {
    const categoria = txt(b.categoria, 20);
    const reg = camposRegistro(b);
    if (reg.error) throw new Error(reg.error);
    await prisma.tramite.update({
      where: { id: t.id },
      data: {
        categoria: categoria in CATEGORIAS ? categoria : t.categoria,
        concesionario: txt(b.concesionario, 40).toUpperCase(),
        vehiculo: txt(b.vehiculo),
        serie: txt(b.serie, 40).toUpperCase(),
        motor: txt(b.motor, 40).toUpperCase(),
        placa: txt(b.placa, 12).toUpperCase().replace(/[^A-Z0-9-]/g, ""),
        nota: txt(b.nota, 500),
        ...reg.valores,
      },
    });
    await auditar(actor, "tramite_editado", t.codigo);
    return { ok: true };
  }

  if (b.accion === "archivar") {
    const archivado = !t.archivado;
    await prisma.tramite.update({ where: { id: t.id }, data: { archivado } });
    await auditar(actor, archivado ? "tramite_archivado" : "tramite_restaurado", t.codigo);
    return { ok: true, archivado };
  }
  throw new Error("Acción no válida.");
});
