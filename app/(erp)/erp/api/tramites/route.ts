// Crear trámite (TIVe o placa) desde el ERP Comercial. Si el DNI no está en Clientes, se crea el cliente con nombre y celular.
import { handler } from "@/lib/erp-comercial/api";
import { exigirEditor } from "@/lib/erp-comercial/portal";
import { crearTramiteDesdeFormulario } from "@/lib/erp-comercial/tramites-crear";

export const POST = handler(async (req: Request) => {
  const u = await exigirEditor();
  const b = (await req.json()) as Record<string, unknown>;
  return crearTramiteDesdeFormulario(b, { usuario: u.usuario, nombre: u.nombre, actor: `equipo:${u.usuario}` }, "");
});
