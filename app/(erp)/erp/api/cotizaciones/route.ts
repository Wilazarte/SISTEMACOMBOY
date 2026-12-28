import { handler } from "@/lib/erp-comercial/api";
import { crearCotizacion } from "@/lib/erp-comercial/cotizaciones";

// POST { clienteId, items: [{ equipoId, cantidad }], notas? }
export const POST = handler(async (req: Request) => {
  const b = await req.json();
  return crearCotizacion(b.clienteId, (b.items ?? []).filter((i: { equipoId: string }) => i.equipoId), b.notas);
});
