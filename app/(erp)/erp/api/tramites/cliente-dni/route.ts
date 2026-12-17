// ¿El DNI ya está en Clientes? Para el formulario de Nuevo trámite: si está, no se autocompletan nombres.
import { prisma } from "@/lib/erp-comercial/prisma";
import { handler } from "@/lib/erp-comercial/api";
import { exigirEditor } from "@/lib/erp-comercial/portal";

export const GET = handler(async (req: Request) => {
  await exigirEditor();
  const dni = (new URL(req.url).searchParams.get("dni") ?? "").replace(/\D/g, "");
  if (!/^\d{8}$/.test(dni)) throw new Error("DNI no válido (8 dígitos).");
  const c = await prisma.cliente.findUnique({ where: { documento: dni }, select: { razonSocial: true } });
  return { existe: !!c, nombre: c?.razonSocial ?? "" };
});
