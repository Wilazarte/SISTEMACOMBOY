import { prisma } from "@/lib/erp-comercial/prisma";
import { generarCotizacionPDF } from "@/lib/erp-comercial/pdf";

export const dynamic = "force-dynamic";

// PDF de la cotizacion (el mismo que se envia por WhatsApp)
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const cot = await prisma.cotizacion.findUnique({
    where: { id: params.id },
    include: { cliente: true, items: { include: { equipo: true } } },
  });
  if (!cot) return new Response("No encontrada", { status: 404 });
  const buffer = await generarCotizacionPDF(cot);
  return new Response(new Uint8Array(buffer), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="Cotizacion-${cot.numero}.pdf"` },
  });
}
