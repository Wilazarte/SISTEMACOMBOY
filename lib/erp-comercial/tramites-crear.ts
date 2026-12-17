// Alta de un trámite (TIVe o placa) a partir del formulario. La usan el ERP Comercial (/erp/api/tramites)
// y el registro desde Secocha (/api/sucursal/tramites). Sin cambios de acceso: quien llama valida su sesión.
import { prisma } from "@/lib/erp-comercial/prisma";
import { auditar, siguienteCodigo } from "@/lib/erp-comercial/portal";
import { CATEGORIAS, camposRegistro, celularPeru, dniValido, esTipo, estadoInicial } from "@/lib/erp-comercial/tramites";

const txt = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function crearTramiteDesdeFormulario(
  b: Record<string, unknown>,
  autor: { usuario: string; nombre: string; actor: string },
  sede: "" | "SECOCHA",
): Promise<{ id: string; codigo: string }> {
  const tipo = b.tipo;
  if (!esTipo(tipo)) throw new Error("Elija TIVE o placa.");
  const categoria = txt(b.categoria, 20);
  if (!(categoria in CATEGORIAS)) throw new Error("Elija el tipo de vehículo.");

  let clienteId = txt(b.clienteId, 40);
  if (!clienteId) {
    const dni = txt(b.dni, 12).replace(/\D/g, "");
    if (!dniValido(dni)) throw new Error("DNI no válido (8 dígitos).");
    const existe = await prisma.cliente.findUnique({ where: { documento: dni } });
    if (existe) clienteId = existe.id;
    else {
      const nombre = txt(b.nombre, 120).toUpperCase();
      const cel = celularPeru(txt(b.celular, 20));
      if (nombre.length < 3) throw new Error("Escriba nombres y apellidos del cliente.");
      if (!cel) throw new Error("Celular no válido (9 dígitos, empieza con 9).");
      const c = await prisma.cliente.create({
        data: { tipoDocumento: "DNI", documento: dni, razonSocial: nombre, contacto: nombre, telefono: cel, region: "AREQUIPA", tipoCliente: "RETAIL", etapa: "POSTVENTA" },
      });
      clienteId = c.id;
      await auditar(autor.actor, "cliente_creado", `${c.id} desde trámites`);
    }
  }
  const cliente = await prisma.cliente.findUnique({ where: { id: clienteId } });
  if (!cliente) throw new Error("Cliente no encontrado.");

  const reg = camposRegistro(b);
  if (reg.error) throw new Error(reg.error);

  const estado = estadoInicial(tipo);
  const codigo = await siguienteCodigo(tipo);
  const t = await prisma.tramite.create({
    data: {
      codigo, clienteId, tipo, estado, categoria, sede,
      concesionario: txt(b.concesionario, 40).toUpperCase(),
      vehiculo: txt(b.vehiculo),
      serie: txt(b.serie, 40).toUpperCase(),
      motor: txt(b.motor, 40).toUpperCase(),
      placa: txt(b.placa, 12).toUpperCase().replace(/[^A-Z0-9-]/g, ""),
      nota: txt(b.nota, 500),
      ...reg.valores,
      creadoPor: autor.usuario,
      historial: { create: { estado, nota: txt(b.notaInicial, 300), usuario: autor.nombre } },
    },
  });
  await auditar(autor.actor, "tramite_creado", `${codigo} cliente ${clienteId}${sede ? ` sede ${sede}` : ""}`);
  return { id: t.id, codigo };
}
