// Registro de trámites desde la sede Secocha. Secocha solo lista y crea sus propios registros (sede SECOCHA).
import { NextResponse } from "next/server";
import { prisma } from "@/lib/erp-comercial/prisma";
import { crearTramiteDesdeFormulario } from "@/lib/erp-comercial/tramites-crear";
import { SEDE_SECOCHA, secochaUsuario } from "@/lib/sucursal-tramites-servidor";

export async function GET() {
  const u = await secochaUsuario();
  if (!u) return NextResponse.json({ error: "Sesión vencida o sin acceso a Secocha." }, { status: 401 });
  // Sin datos del cliente de Arequipa: solo el DNI que digitó Secocha
  const filas = await prisma.tramite.findMany({
    where: { sede: SEDE_SECOCHA, creadoPor: u.usuario },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, codigo: true, tipo: true, estado: true, placa: true, createdAt: true, cliente: { select: { documento: true } } },
  });
  return NextResponse.json(filas.map((f) => ({ id: f.id, codigo: f.codigo, tipo: f.tipo, estado: f.estado, placa: f.placa, creado: f.createdAt, dni: f.cliente.documento })));
}

export async function POST(req: Request) {
  const u = await secochaUsuario();
  if (!u) return NextResponse.json({ error: "Sesión vencida o sin acceso a Secocha." }, { status: 401 });
  let b: Record<string, unknown>;
  try {
    b = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido (JSON)." }, { status: 400 });
  }
  delete b.clienteId; // Secocha no elige clientes existentes: el cliente sale del DNI
  try {
    const r = await crearTramiteDesdeFormulario(b, { usuario: u.usuario, nombre: u.nombre, actor: `sucursal:${u.usuario}` }, SEDE_SECOCHA);
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
