import { prisma } from "@/lib/erp-comercial/prisma";
import { handler, type Ctx } from "@/lib/erp-comercial/api";
import { convertirCotizacionEnVenta } from "@/lib/erp-comercial/ventas";
import { enviarCotizacionWA } from "@/lib/erp-comercial/cotizaciones";

// PATCH { accion: "ganar" | "rechazar" | "enviar" }
export const PATCH = handler(async (req: Request, { params }: Ctx) => {
  const { accion } = await req.json();
  const cot = await prisma.cotizacion.findUniqueOrThrow({
    where: { id: params.id },
    include: { cliente: { include: { vendedor: true } }, items: { include: { equipo: true } } },
  });
  if (accion === "ganar") return convertirCotizacionEnVenta(cot.id);
  if (accion === "rechazar") {
    await prisma.cliente.update({ where: { id: cot.clienteId }, data: { etapa: "PERDIDO" } });
    return prisma.cotizacion.update({ where: { id: cot.id }, data: { estado: "RECHAZADA" } });
  }
  if (accion === "enviar") return enviarCotizacionWA(cot.id, "MANUAL");
  throw new Error("Accion invalida");
});

export const DELETE = handler(async (_req: Request, { params }: Ctx) => prisma.cotizacion.delete({ where: { id: params.id } }));
