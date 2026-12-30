// =====================================================================
// Definición de cada ficha que se guarda como registro (tabla registros_modulo, SQL 20270118).
// La pantalla genérica components/registros/RegistroModulo.tsx arma el formulario, la tabla, los avisos y los
// totales con esta definición. Para agregar una ficha nueva: una entrada aquí + su botón en lib/inicioModulos.ts.
// =====================================================================

import type { ModuloRegistro, Registro } from "./registros";

export type TipoCampo = "texto" | "numero" | "moneda" | "fecha" | "mes" | "select" | "textarea" | "archivo";

export interface CampoDef {
  clave: string;
  etiqueta: string;
  tipo: TipoCampo;
  opciones?: string[];
  requerido?: boolean;
  /** Se muestra en la tabla. */
  enTabla?: boolean;
  ayuda?: string;
}

export interface DefRegistro {
  slug: string;
  modulo: ModuloRegistro;
  titulo: string;
  descripcion: string;
  campos: CampoDef[];
  /** Estados posibles (el primero es el inicial). Sin estados: ACTIVO. */
  estados?: string[];
  /** Estados que ya no generan avisos. */
  cerrados?: string[];
  /** Roles que pueden cambiar el estado (p. ej. aprobar descuentos). Sin esto: cualquiera del módulo. */
  rolesEstado?: string[];
  /** Aviso del registro (vencimientos, atrasos). */
  aviso?: (d: Record<string, unknown>, r: Registro) => string | null;
  /** Totales de la cabecera. */
  totales?: (regs: Registro[]) => [string, string][];
  /** Ajusta los datos antes de guardar (cálculos). */
  calcular?: (d: Record<string, unknown>) => Record<string, unknown>;
  /** Plantilla de registros para crear de una vez (p. ej. pasos del cierre del mes). */
  plantilla?: { boton: string; pedir: CampoDef; crear: (valor: string) => Record<string, unknown>[] };
}

// ------------------------------------------------------------ utilidades
const hoyIso = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const dias = (iso?: unknown): number | null => {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  return Math.round((Date.parse(`${iso.slice(0, 10)}T12:00:00`) - Date.parse(`${hoyIso()}T12:00:00`)) / 86_400_000);
};
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
const s = (n: number) => `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const delMes = (regs: Registro[], clave = "fecha") => regs.filter((r) => r.estado !== "ANULADO" && String(r.data[clave] ?? "").slice(0, 7) === hoyIso().slice(0, 7));
const vence = (etiqueta: string, iso: unknown, margen = 30): string | null => {
  const d = dias(iso);
  if (d === null) return null;
  if (d < 0) return `${etiqueta} vencido hace ${-d} día(s)`;
  if (d <= margen) return `${etiqueta} vence en ${d} día(s)`;
  return null;
};
const sumarDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const AREAS = ["COMERCIAL", "LOGISTICA", "PRODUCCION", "FINANZAS", "GERENCIA"];

export const PASOS_CIERRE = [
  "Cuadrar cajas y bancos del mes",
  "Registrar todas las compras y gastos",
  "Registrar todas las ventas y cobros",
  "Revisar OC pagadas sin factura",
  "Cerrar planilla y adelantos",
  "Calcular IGV y renta del mes",
  "Revisar inventario valorizado",
  "Emitir estados financieros",
];

// ------------------------------------------------------------ definiciones
export const DEF_REGISTROS: DefRegistro[] = [
  // ---------------- COMERCIAL ----------------
  {
    slug: "estudio-mercado",
    modulo: "COMERCIAL",
    titulo: "Estudio de mercado",
    descripcion: "Registro de minas y empresas por zona: qué equipos usan, demanda estimada y precios de la competencia.",
    campos: [
      { clave: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "zona", etiqueta: "Zona", tipo: "texto", requerido: true, enTabla: true, ayuda: "Secocha, Chala, Nazca, Puno…" },
      { clave: "segmento", etiqueta: "Segmento", tipo: "select", opciones: ["MINERÍA ARTESANAL", "PEQUEÑA MINERÍA", "MEDIANA MINERÍA", "GRAN MINERÍA", "CONTRATISTA"], enTabla: true },
      { clave: "empresa", etiqueta: "Mina / empresa", tipo: "texto", requerido: true, enTabla: true },
      { clave: "equipos", etiqueta: "Equipos que usan", tipo: "textarea", enTabla: true },
      { clave: "demanda", etiqueta: "Demanda estimada (equipos/año)", tipo: "numero", enTabla: true },
      { clave: "competidor", etiqueta: "Competidor principal", tipo: "texto", enTabla: true },
      { clave: "precioCompetencia", etiqueta: "Precio de la competencia", tipo: "moneda" },
      { clave: "fuente", etiqueta: "Fuente (visita, llamada, feria…)", tipo: "texto" },
      { clave: "notas", etiqueta: "Notas", tipo: "textarea" },
    ],
    totales: (r) => {
      const v = r.filter((x) => x.estado !== "ANULADO");
      return [
        ["Registros", String(v.length)],
        ["Zonas", String(new Set(v.map((x) => String(x.data.zona ?? "").toUpperCase())).size)],
        ["Demanda estimada", `${v.reduce((a, x) => a + num(x.data.demanda), 0)} equipos/año`],
      ];
    },
  },
  {
    slug: "postventa",
    modulo: "COMERCIAL",
    titulo: "Postventa, garantías y reclamos",
    descripcion: "Seguimiento después de la entrega: encuesta, garantía por N° de serie y reclamos con su solución.",
    estados: ["ABIERTO", "EN PROCESO", "CERRADO"],
    cerrados: ["CERRADO"],
    campos: [
      { clave: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "tipo", etiqueta: "Tipo", tipo: "select", opciones: ["ENCUESTA", "GARANTÍA", "RECLAMO"], requerido: true, enTabla: true },
      { clave: "cliente", etiqueta: "Cliente", tipo: "texto", requerido: true, enTabla: true },
      { clave: "documento", etiqueta: "NP / comprobante", tipo: "texto", enTabla: true },
      { clave: "equipo", etiqueta: "Equipo y N° de serie", tipo: "texto", enTabla: true },
      { clave: "garantiaHasta", etiqueta: "Garantía hasta", tipo: "fecha", enTabla: true },
      { clave: "descripcion", etiqueta: "Detalle", tipo: "textarea", requerido: true },
      { clave: "solucion", etiqueta: "Solución", tipo: "textarea" },
      { clave: "satisfaccion", etiqueta: "Satisfacción (1 a 5)", tipo: "select", opciones: ["1", "2", "3", "4", "5"] },
      { clave: "responsable", etiqueta: "Responsable", tipo: "texto" },
    ],
    aviso: (d, r) => {
      if (d.tipo === "RECLAMO" && r.estado !== "CERRADO" && (dias(d.fecha) ?? 0) < -7) return `Reclamo abierto hace ${-(dias(d.fecha) ?? 0)} días`;
      return d.tipo === "GARANTÍA" ? vence("Garantía", d.garantiaHasta) : null;
    },
    totales: (r) => {
      const v = r.filter((x) => x.estado !== "ANULADO");
      const notas = v.map((x) => num(x.data.satisfaccion)).filter((n) => n > 0);
      return [
        ["Reclamos abiertos", String(v.filter((x) => x.data.tipo === "RECLAMO" && x.estado !== "CERRADO").length)],
        ["Garantías vigentes", String(v.filter((x) => x.data.tipo === "GARANTÍA" && (dias(x.data.garantiaHasta) ?? -1) >= 0).length)],
        ["Satisfacción promedio", notas.length ? (notas.reduce((a, n) => a + n, 0) / notas.length).toFixed(1) : "-"],
      ];
    },
  },
  {
    slug: "lanzamiento-equipo",
    modulo: "COMERCIAL",
    titulo: "Lanzamiento de equipo",
    descripcion: "Plan de salida al mercado de un equipo nuevo: fecha, precio, ficha técnica y abastecimiento con Logística.",
    estados: ["PLANIFICADO", "EN CURSO", "LANZADO", "CANCELADO"],
    cerrados: ["LANZADO", "CANCELADO"],
    campos: [
      { clave: "equipo", etiqueta: "Equipo", tipo: "texto", requerido: true, enTabla: true },
      { clave: "modelo", etiqueta: "Modelo", tipo: "texto", enTabla: true },
      { clave: "fechaLanzamiento", etiqueta: "Fecha de lanzamiento", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "precio", etiqueta: "Precio de lanzamiento (con IGV)", tipo: "moneda", enTabla: true },
      { clave: "mercado", etiqueta: "Zonas / clientes objetivo", tipo: "textarea" },
      { clave: "abastecimiento", etiqueta: "Pedido a Logística (stock inicial)", tipo: "textarea", ayuda: "Envíelo también por el Puente entre módulos" },
      { clave: "ficha", etiqueta: "Ficha técnica", tipo: "archivo" },
    ],
    aviso: (d, r) => (r.estado === "PLANIFICADO" || r.estado === "EN CURSO" ? vence("Lanzamiento", d.fechaLanzamiento, 15) : null),
  },
  {
    slug: "aprobacion-descuentos",
    modulo: "COMERCIAL",
    titulo: "Aprobación de descuentos",
    descripcion: "Los descuentos mayores al tope piden aprobación antes de emitir la cotización o la nota de pedido. Aprueba Soporte (administrador).",
    estados: ["PENDIENTE", "APROBADO", "RECHAZADO"],
    cerrados: ["APROBADO", "RECHAZADO"],
    rolesEstado: ["creador", "soporte"],
    campos: [
      { clave: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "cliente", etiqueta: "Cliente", tipo: "texto", requerido: true, enTabla: true },
      { clave: "documento", etiqueta: "Cotización / NP", tipo: "texto", enTabla: true },
      { clave: "montoVenta", etiqueta: "Monto de la venta (con IGV)", tipo: "moneda", requerido: true, enTabla: true },
      { clave: "descuentoPct", etiqueta: "Descuento (%)", tipo: "numero", requerido: true, enTabla: true },
      { clave: "descuentoMonto", etiqueta: "Descuento (S/)", tipo: "moneda", enTabla: true, ayuda: "Se calcula solo" },
      { clave: "motivo", etiqueta: "Motivo", tipo: "textarea", requerido: true },
      { clave: "respuesta", etiqueta: "Respuesta del aprobador", tipo: "textarea" },
    ],
    calcular: (d) => ({ ...d, descuentoMonto: Math.round(num(d.montoVenta) * num(d.descuentoPct)) / 100 }),
    aviso: (d, r) => (r.estado === "PENDIENTE" ? `Esperando aprobación (${num(d.descuentoPct)}%)` : null),
  },
  // ---------------- LOGÍSTICA ----------------
  {
    slug: "flota",
    modulo: "LOGISTICA",
    titulo: "Flota propia",
    descripcion: "Vehículos de la empresa: kilometraje, mantenimiento, SOAT y revisión técnica con avisos de vencimiento.",
    estados: ["OPERATIVO", "EN TALLER", "BAJA"],
    cerrados: ["BAJA"],
    campos: [
      { clave: "placa", etiqueta: "Placa", tipo: "texto", requerido: true, enTabla: true },
      { clave: "tipo", etiqueta: "Tipo", tipo: "select", opciones: ["CAMIONETA", "CAMIÓN", "FURGÓN", "MOTO", "MONTACARGAS", "OTRO"], enTabla: true },
      { clave: "marca", etiqueta: "Marca / modelo", tipo: "texto", enTabla: true },
      { clave: "anio", etiqueta: "Año", tipo: "numero" },
      { clave: "km", etiqueta: "Kilometraje actual", tipo: "numero", enTabla: true },
      { clave: "soat", etiqueta: "SOAT vence", tipo: "fecha", enTabla: true },
      { clave: "revision", etiqueta: "Revisión técnica vence", tipo: "fecha", enTabla: true },
      { clave: "proxMantKm", etiqueta: "Próximo mantenimiento (km)", tipo: "numero" },
      { clave: "conductor", etiqueta: "Conductor asignado", tipo: "texto", enTabla: true },
    ],
    aviso: (d) => {
      const a = [vence("SOAT", d.soat), vence("Revisión técnica", d.revision)].filter(Boolean);
      if (num(d.proxMantKm) > 0 && num(d.km) >= num(d.proxMantKm) - 500) a.push("Mantenimiento por kilometraje");
      return a.length ? a.join(" · ") : null;
    },
  },
  {
    slug: "combustible",
    modulo: "LOGISTICA",
    titulo: "Combustible",
    descripcion: "Abastecimiento por vehículo y viaje: galones, precio, grifo y kilometraje.",
    campos: [
      { clave: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "placa", etiqueta: "Placa", tipo: "texto", requerido: true, enTabla: true },
      { clave: "galones", etiqueta: "Galones", tipo: "numero", requerido: true, enTabla: true },
      { clave: "precioGalon", etiqueta: "Precio por galón (S/)", tipo: "moneda", requerido: true },
      { clave: "total", etiqueta: "Total (S/)", tipo: "moneda", enTabla: true, ayuda: "Se calcula solo" },
      { clave: "km", etiqueta: "Kilometraje", tipo: "numero", enTabla: true },
      { clave: "grifo", etiqueta: "Grifo", tipo: "texto", enTabla: true },
      { clave: "destino", etiqueta: "Viaje / destino", tipo: "texto", enTabla: true },
      { clave: "conductor", etiqueta: "Conductor", tipo: "texto" },
      { clave: "comprobante", etiqueta: "Comprobante", tipo: "archivo" },
    ],
    calcular: (d) => ({ ...d, total: Math.round(num(d.galones) * num(d.precioGalon) * 100) / 100 }),
    totales: (r) => {
      const m = delMes(r);
      return [
        ["Gasto del mes", s(m.reduce((a, x) => a + num(x.data.total), 0))],
        ["Galones del mes", m.reduce((a, x) => a + num(x.data.galones), 0).toFixed(1)],
        ["Vehículos", String(new Set(m.map((x) => String(x.data.placa ?? "").toUpperCase())).size)],
      ];
    },
  },
  {
    slug: "rutas",
    modulo: "LOGISTICA",
    titulo: "Programación de rutas",
    descripcion: "Agenda de despachos por día y ruta, juntando envíos al mismo destino.",
    estados: ["PROGRAMADA", "EN RUTA", "COMPLETADA", "CANCELADA"],
    cerrados: ["COMPLETADA", "CANCELADA"],
    campos: [
      { clave: "fecha", etiqueta: "Fecha de salida", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "destino", etiqueta: "Ruta / destino", tipo: "texto", requerido: true, enTabla: true },
      { clave: "placa", etiqueta: "Vehículo (placa) o agencia", tipo: "texto", enTabla: true },
      { clave: "conductor", etiqueta: "Conductor", tipo: "texto", enTabla: true },
      { clave: "despachos", etiqueta: "Órdenes de despacho / guías", tipo: "textarea", enTabla: true, ayuda: "OD-0012, OD-0015…" },
      { clave: "retorno", etiqueta: "Retorno estimado", tipo: "fecha" },
      { clave: "notas", etiqueta: "Notas", tipo: "textarea" },
    ],
    aviso: (d, r) => (r.estado === "PROGRAMADA" && (dias(d.fecha) ?? 1) < 0 ? "Salida pasada sin marcar en ruta" : null),
  },
  {
    slug: "asignacion-personal",
    modulo: "LOGISTICA",
    titulo: "Asignación de personal",
    descripcion: "Trabajadores asignados a carga, transporte, almacén y planta por día, con horas por actividad.",
    campos: [
      { clave: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "trabajador", etiqueta: "Trabajador", tipo: "texto", requerido: true, enTabla: true },
      { clave: "actividad", etiqueta: "Actividad", tipo: "select", opciones: ["CARGA Y DESCARGA", "TRANSPORTE", "ALMACÉN", "PLANTA", "OTRO"], requerido: true, enTabla: true },
      { clave: "horas", etiqueta: "Horas", tipo: "numero", requerido: true, enTabla: true },
      { clave: "referencia", etiqueta: "OP / OD / referencia", tipo: "texto", enTabla: true },
      { clave: "notas", etiqueta: "Notas", tipo: "textarea" },
    ],
    totales: (r) => {
      const m = delMes(r);
      const por = (a: string) => m.filter((x) => x.data.actividad === a).reduce((t, x) => t + num(x.data.horas), 0);
      return [
        ["Horas del mes", String(m.reduce((a, x) => a + num(x.data.horas), 0))],
        ["Carga y transporte", `${por("CARGA Y DESCARGA") + por("TRANSPORTE")} h`],
        ["Planta y almacén", `${por("PLANTA") + por("ALMACÉN")} h`],
      ];
    },
  },
  {
    slug: "inventario-fisico",
    modulo: "LOGISTICA",
    titulo: "Inventario físico",
    descripcion: "Conteo por ubicación contra el saldo del sistema. Las diferencias se ajustan en Stock y Kardex con su motivo.",
    estados: ["CONTADO", "AJUSTADO", "SIN DIFERENCIA"],
    cerrados: ["AJUSTADO", "SIN DIFERENCIA"],
    campos: [
      { clave: "fecha", etiqueta: "Fecha del conteo", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "almacen", etiqueta: "Almacén", tipo: "select", opciones: ["TALLER PRINCIPAL", "SUCURSAL SECOCHA", "SUCURSAL ABANCAY"], requerido: true, enTabla: true },
      { clave: "producto", etiqueta: "Producto", tipo: "texto", requerido: true, enTabla: true },
      { clave: "ubicacion", etiqueta: "Ubicación", tipo: "texto", enTabla: true },
      { clave: "contado", etiqueta: "Cantidad contada", tipo: "numero", requerido: true, enTabla: true },
      { clave: "sistema", etiqueta: "Saldo en el sistema", tipo: "numero", enTabla: true, ayuda: "Se llena solo con el stock al guardar" },
      { clave: "diferencia", etiqueta: "Diferencia", tipo: "numero", enTabla: true },
      { clave: "observacion", etiqueta: "Observación", tipo: "textarea" },
    ],
    calcular: (d) => ({ ...d, diferencia: Math.round((num(d.contado) - num(d.sistema)) * 100) / 100 }),
    aviso: (d, r) => (r.estado === "CONTADO" && num(d.diferencia) !== 0 ? `Diferencia de ${num(d.diferencia)}: ajustar en Stock y Kardex` : null),
  },
  // ---------------- PRODUCCIÓN ----------------
  {
    slug: "no-conformidades",
    modulo: "PRODUCCION",
    titulo: "No conformidades",
    descripcion: "Falla detectada en QC, proceso, proveedor o postventa: causa, acción correctiva, responsable y fecha.",
    estados: ["ABIERTA", "EN ACCIÓN", "CERRADA"],
    cerrados: ["CERRADA"],
    campos: [
      { clave: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "origen", etiqueta: "Origen", tipo: "select", opciones: ["QC", "PROCESO", "PROVEEDOR", "POSTVENTA"], requerido: true, enTabla: true },
      { clave: "referencia", etiqueta: "OP / equipo / OC", tipo: "texto", enTabla: true },
      { clave: "descripcion", etiqueta: "Falla", tipo: "textarea", requerido: true, enTabla: true },
      { clave: "causa", etiqueta: "Causa raíz", tipo: "textarea" },
      { clave: "accion", etiqueta: "Acción correctiva", tipo: "textarea" },
      { clave: "responsable", etiqueta: "Responsable", tipo: "texto", enTabla: true },
      { clave: "compromiso", etiqueta: "Fecha compromiso", tipo: "fecha", enTabla: true },
    ],
    aviso: (d, r) => (r.estado !== "CERRADA" ? vence("Compromiso", d.compromiso, 3) : null),
    totales: (r) => {
      const v = r.filter((x) => x.estado !== "ANULADO");
      return [
        ["Abiertas", String(v.filter((x) => x.estado !== "CERRADA").length)],
        ["Del mes", String(delMes(v).length)],
        ["Cerradas", String(v.filter((x) => x.estado === "CERRADA").length)],
      ];
    },
  },
  {
    slug: "mantenimiento-preventivo",
    modulo: "PRODUCCION",
    titulo: "Mantenimiento preventivo",
    descripcion: "Plan por máquina: tarea, frecuencia y próxima fecha. Avisa cuando toca; al hacerlo, registre la fecha y se reprograma solo.",
    estados: ["ACTIVO", "SUSPENDIDO"],
    cerrados: ["SUSPENDIDO"],
    campos: [
      { clave: "maquina", etiqueta: "Máquina", tipo: "texto", requerido: true, enTabla: true },
      { clave: "tarea", etiqueta: "Tarea", tipo: "texto", requerido: true, enTabla: true },
      { clave: "frecuencia", etiqueta: "Cada cuántos días", tipo: "numero", requerido: true, enTabla: true },
      { clave: "ultima", etiqueta: "Última vez hecha", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "proxima", etiqueta: "Próxima fecha", tipo: "fecha", enTabla: true, ayuda: "Se calcula sola" },
      { clave: "responsable", etiqueta: "Responsable", tipo: "texto", enTabla: true },
      { clave: "notas", etiqueta: "Notas", tipo: "textarea" },
    ],
    calcular: (d) => (typeof d.ultima === "string" && num(d.frecuencia) > 0 ? { ...d, proxima: sumarDias(d.ultima, num(d.frecuencia)) } : d),
    aviso: (d, r) => (r.estado === "ACTIVO" ? vence("Mantenimiento", d.proxima, 7) : null),
  },
  {
    slug: "paradas-maquina",
    modulo: "PRODUCCION",
    titulo: "Paradas de máquina",
    descripcion: "Cada parada con causa y duración, para medir la disponibilidad de las máquinas.",
    campos: [
      { clave: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "maquina", etiqueta: "Máquina", tipo: "texto", requerido: true, enTabla: true },
      { clave: "horas", etiqueta: "Horas parada", tipo: "numero", requerido: true, enTabla: true },
      { clave: "causa", etiqueta: "Causa", tipo: "select", opciones: ["FALLA MECÁNICA", "FALLA ELÉCTRICA", "FALTA DE MATERIAL", "FALTA DE OPERADOR", "MANTENIMIENTO", "OTRO"], requerido: true, enTabla: true },
      { clave: "op", etiqueta: "OP afectada", tipo: "texto", enTabla: true },
      { clave: "descripcion", etiqueta: "Detalle", tipo: "textarea" },
    ],
    totales: (r) => {
      const m = delMes(r);
      const por = new Map<string, number>();
      m.forEach((x) => por.set(String(x.data.maquina ?? "").toUpperCase(), (por.get(String(x.data.maquina ?? "").toUpperCase()) ?? 0) + num(x.data.horas)));
      const peor = [...por.entries()].sort((a, b) => b[1] - a[1])[0];
      return [
        ["Horas paradas del mes", String(m.reduce((a, x) => a + num(x.data.horas), 0))],
        ["Paradas del mes", String(m.length)],
        ["Máquina más parada", peor ? `${peor[0]} (${peor[1]} h)` : "-"],
      ];
    },
  },
  {
    slug: "documentos-fabricacion",
    modulo: "PRODUCCION",
    titulo: "Documentos de fabricación",
    descripcion: "Planos, listas de piezas y procedimientos por modelo, con su versión vigente.",
    estados: ["VIGENTE", "OBSOLETO"],
    cerrados: ["OBSOLETO"],
    campos: [
      { clave: "modelo", etiqueta: "Modelo", tipo: "texto", requerido: true, enTabla: true },
      { clave: "tipoDoc", etiqueta: "Tipo", tipo: "select", opciones: ["PLANO", "LISTA DE PIEZAS", "PROCEDIMIENTO", "OTRO"], requerido: true, enTabla: true },
      { clave: "codigo", etiqueta: "Código", tipo: "texto", requerido: true, enTabla: true },
      { clave: "version", etiqueta: "Versión", tipo: "texto", requerido: true, enTabla: true },
      { clave: "fecha", etiqueta: "Fecha", tipo: "fecha", enTabla: true },
      { clave: "archivo", etiqueta: "Archivo", tipo: "archivo", requerido: true, enTabla: true },
      { clave: "cambios", etiqueta: "Cambios respecto a la versión anterior", tipo: "textarea" },
    ],
  },
  // ---------------- FINANZAS ----------------
  {
    slug: "conciliacion-bancaria",
    modulo: "FINANZAS",
    titulo: "Conciliación bancaria",
    descripcion: "Cargue los movimientos del estado de cuenta del banco; el sistema los cruza con los pagos de OC por N° de operación o monto y fecha.",
    estados: ["POR CONCILIAR", "CONCILIADO", "OBSERVADO"],
    cerrados: ["CONCILIADO"],
    campos: [
      { clave: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "cuenta", etiqueta: "Cuenta / caja", tipo: "texto", requerido: true, enTabla: true },
      { clave: "operacion", etiqueta: "N° de operación", tipo: "texto", enTabla: true },
      { clave: "descripcion", etiqueta: "Descripción del banco", tipo: "texto", enTabla: true },
      { clave: "monto", etiqueta: "Monto (negativo = salida)", tipo: "moneda", requerido: true, enTabla: true },
      { clave: "documento", etiqueta: "Documento del sistema", tipo: "texto", enTabla: true, ayuda: "Se llena solo si encuentra el pago" },
      { clave: "observacion", etiqueta: "Observación", tipo: "textarea" },
    ],
    aviso: (_d, r) => (r.estado === "POR CONCILIAR" ? "Sin documento del sistema" : null),
  },
  {
    slug: "cierre-mensual",
    modulo: "FINANZAS",
    titulo: "Cierre contable mensual",
    descripcion: "Pasos del cierre de cada mes con responsable y fecha límite. Use el botón para crear los pasos del mes.",
    estados: ["PENDIENTE", "HECHO"],
    cerrados: ["HECHO"],
    campos: [
      { clave: "mes", etiqueta: "Mes", tipo: "mes", requerido: true, enTabla: true },
      { clave: "paso", etiqueta: "Paso", tipo: "texto", requerido: true, enTabla: true },
      { clave: "responsable", etiqueta: "Responsable", tipo: "texto", enTabla: true },
      { clave: "limite", etiqueta: "Fecha límite", tipo: "fecha", enTabla: true },
      { clave: "observacion", etiqueta: "Observación", tipo: "textarea" },
    ],
    aviso: (d, r) => (r.estado === "PENDIENTE" ? vence("Paso", d.limite, 3) : null),
    plantilla: {
      boton: "Crear pasos del mes",
      pedir: { clave: "mes", etiqueta: "Mes a cerrar", tipo: "mes", requerido: true },
      crear: (mes) => {
        const [a, m] = mes.split("-").map(Number);
        const limite = new Date(a, m, 10).toISOString().slice(0, 10); // día 10 del mes siguiente
        return PASOS_CIERRE.map((paso) => ({ mes, paso, limite }));
      },
    },
  },
  {
    slug: "calendario-tributario",
    modulo: "FINANZAS",
    titulo: "Calendario tributario",
    descripcion: "Vencimientos de SUNAT y obligaciones laborales con avisos 5 días antes. Registre las fechas del cronograma oficial (RUC terminado en 6).",
    estados: ["PENDIENTE", "DECLARADO", "PAGADO"],
    cerrados: ["PAGADO"],
    campos: [
      { clave: "obligacion", etiqueta: "Obligación", tipo: "select", opciones: ["PDT 621 (IGV - Renta)", "PLAME", "AFP", "CTS", "GRATIFICACIÓN", "RENTA ANUAL", "DETRACCIONES", "ITAN", "OTRO"], requerido: true, enTabla: true },
      { clave: "periodo", etiqueta: "Periodo", tipo: "mes", requerido: true, enTabla: true },
      { clave: "vence", etiqueta: "Vence", tipo: "fecha", requerido: true, enTabla: true },
      { clave: "monto", etiqueta: "Monto", tipo: "moneda", enTabla: true },
      { clave: "constancia", etiqueta: "Constancia", tipo: "archivo" },
      { clave: "observacion", etiqueta: "Observación", tipo: "textarea" },
    ],
    aviso: (d, r) => (r.estado !== "PAGADO" ? vence("Vencimiento", d.vence, 5) : null),
  },
  {
    slug: "presupuesto-area",
    modulo: "FINANZAS",
    titulo: "Presupuesto anual por área",
    descripcion: "Presupuesto de gastos e ingresos por área y mes. Real vs presupuesto lo compara con lo registrado.",
    campos: [
      { clave: "mes", etiqueta: "Mes", tipo: "mes", requerido: true, enTabla: true },
      { clave: "area", etiqueta: "Área", tipo: "select", opciones: AREAS, requerido: true, enTabla: true },
      { clave: "tipo", etiqueta: "Tipo", tipo: "select", opciones: ["GASTO", "INGRESO"], requerido: true, enTabla: true },
      { clave: "concepto", etiqueta: "Concepto", tipo: "texto", requerido: true, enTabla: true },
      { clave: "monto", etiqueta: "Monto (S/)", tipo: "moneda", requerido: true, enTabla: true },
    ],
    totales: (r) => {
      const v = r.filter((x) => x.estado !== "ANULADO" && String(x.data.mes ?? "").slice(0, 4) === hoyIso().slice(0, 4));
      const t = (tipo: string) => v.filter((x) => x.data.tipo === tipo).reduce((a, x) => a + num(x.data.monto), 0);
      return [
        [`Gastos ${hoyIso().slice(0, 4)}`, s(t("GASTO"))],
        [`Ingresos ${hoyIso().slice(0, 4)}`, s(t("INGRESO"))],
        ["Resultado presupuestado", s(t("INGRESO") - t("GASTO"))],
      ];
    },
  },
];

export const defRegistro = (slug: string): DefRegistro | undefined => DEF_REGISTROS.find((d) => d.slug === slug);

/** Ruta de la ficha dentro de su módulo (así cada usuario solo la abre en el suyo). */
export const RUTA_MODULO_REGISTRO: Record<ModuloRegistro, string> = { COMERCIAL: "/ventas/r", LOGISTICA: "/logistica/r", PRODUCCION: "/produccion/r", FINANZAS: "/finanzas/r" };
export const rutaRegistro = (d: DefRegistro) => `${RUTA_MODULO_REGISTRO[d.modulo]}/${d.slug}`;
