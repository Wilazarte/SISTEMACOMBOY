import { NextResponse } from "next/server";
import { ejecutarAutomatizaciones } from "@/lib/erp-comercial/automations";

export const dynamic = "force-dynamic";
// Procesar mensajes programados puede tardar varios segundos
export const maxDuration = 60;

// Cron de Vercel (vercel.json): llama GET con "Authorization: Bearer CRON_SECRET".
// Reutiliza el motor de automatizaciones; el envio respeta la ventana de 24 h (texto libre dentro, plantilla fuera).
export async function GET(req: Request) {
  const secreto = (process.env.CRON_SECRET ?? "").trim();
  if (!secreto) return NextResponse.json({ error: "Falta CRON_SECRET en Vercel" }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  try {
    const resultado = await ejecutarAutomatizaciones();
    return NextResponse.json({ ok: true, ...resultado });
  } catch (e) {
    console.error("[cron] automatizaciones", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status: 500 });
  }
}
