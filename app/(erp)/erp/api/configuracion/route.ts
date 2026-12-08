import { NextResponse } from "next/server";
import { prisma } from "@/lib/erp-comercial/prisma";
import { CONFIG_DEFAULTS } from "@/lib/erp-comercial/constants";

export const dynamic = "force-dynamic";

const NUMERICAS = ["diasSinContactoProspecto", "diasPostVenta", "diasAvisoMantenimiento"];
const BOOLEANAS = ["autoEnviarMantenimiento", "autoEnviarPostVenta", "autoEnviarSeguimiento"];

// Guarda solo las claves conocidas (CONFIG_DEFAULTS). Nunca borra filas: sólo actualiza o crea.
export async function PUT(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  const cambios: { clave: string; valor: string }[] = [];
  for (const clave of Object.keys(CONFIG_DEFAULTS)) {
    if (!(clave in body)) continue;
    const v = body[clave];
    if (NUMERICAS.includes(clave)) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 365) return NextResponse.json({ error: `${clave} debe ser un entero entre 0 y 365` }, { status: 400 });
      cambios.push({ clave, valor: String(n) });
    } else if (BOOLEANAS.includes(clave)) {
      cambios.push({ clave, valor: v === true || v === "true" ? "true" : "false" });
    }
  }
  await prisma.$transaction(cambios.map((c) => prisma.configuracion.upsert({ where: { clave: c.clave }, update: { valor: c.valor }, create: c })));
  return NextResponse.json({ ok: true, guardados: cambios.length });
}
