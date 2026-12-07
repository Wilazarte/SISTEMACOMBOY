// =====================================================================
// Funciones nuevas de la arquitectura de 4 módulos (Williams, 2026-12-07; lista aprobada en
// /mnt/project-files/auditoria-flujos/Modulos-items-y-subitems-ERP-COMBOY-VID.pdf).
// Cada una ya tiene su botón en el INICIO de su módulo, dentro de su grupo, y abre /funciones-nuevas/{slug} con lo
// que hará. Cuando una se programa, su botón pasa a apuntar a la pantalla real y se quita de esta lista.
// Sin imports de lib/inicioModulos.ts (evita el ciclo).
// =====================================================================

export type ModuloFuncionNueva = "ventas" | "logistica" | "produccion" | "finanzas";

export interface FuncionNueva {
  slug: string;
  modulo: ModuloFuncionNueva;
  /** Grupo del INICIO donde va su botón (mismo nombre que en lib/inicioModulos.ts). */
  grupo: string;
  titulo: string;
  /** Qué hará, en una o dos frases. */
  descripcion: string;
  /** Qué ahorra al área (tiempo, costo o errores). */
  beneficio: string;
  /** Con qué otro módulo se comunica, si aplica. */
  conecta?: string;
  /** Pantalla real cuando ya está programada (el botón del INICIO va directo ahí, sin "en preparación"). */
  destino?: string;
}

export const FUNCIONES_NUEVAS: FuncionNueva[] = [
  // ---------------- COMERCIAL ----------------
  { slug: "estudio-mercado", destino: "/ventas/r/estudio-mercado", modulo: "ventas", grupo: "Clientes y seguimiento", titulo: "Estudio de mercado", descripcion: "Registro de estudios por segmento minero: zona, tamaño de mina, equipos que usan y demanda estimada.", beneficio: "Decide qué equipos ofrecer y dónde vender con datos, no con intuición." },
  { slug: "postventa", destino: "/ventas/r/postventa", modulo: "ventas", grupo: "Clientes y seguimiento", titulo: "Postventa, garantías y reclamos", descripcion: "Seguimiento después de la entrega: encuesta, garantía del equipo por N° de serie y reclamos con su solución.", beneficio: "Atiende al cliente a tiempo y mide la calidad del equipo vendido.", conecta: "Producción (no conformidades)" },
  { slug: "simulador-margen", destino: "/ventas/simulador-margen", modulo: "ventas", grupo: "Precios y cotización", titulo: "Simulador de margen", descripcion: "Calcula el precio de venta desde el costo de fabricación (Producción) más gastos y utilidad deseada.", beneficio: "Evita vender por debajo del costo.", conecta: "Producción (costo por modelo)" },
  { slug: "aprobacion-descuentos", destino: "/ventas/r/aprobacion-descuentos", modulo: "ventas", grupo: "Precios y cotización", titulo: "Aprobación de descuentos", descripcion: "Un descuento por encima del tope pide aprobación antes de emitir la cotización o la nota de pedido.", beneficio: "Protege el margen sin frenar las ventas normales." },
  { slug: "acta-entrega-venta", destino: "/dashboard/ventas?tab=despachos", modulo: "ventas", grupo: "Pedidos y despacho", titulo: "Acta de entrega de venta", descripcion: "Acta con firma del cliente al entregar el equipo o el pedido, ligada a la nota de pedido, la factura y la guía.", beneficio: "Cierra el flujo de venta y respalda la cobranza.", conecta: "Logística (despacho)" },
  { slug: "recordatorios-cobro", destino: "/ventas/recordatorios-cobro", modulo: "ventas", grupo: "Facturación y cobranza", titulo: "Recordatorios de cobro", descripcion: "Aviso automático antes y después del vencimiento de cada factura por cobrar.", beneficio: "Reduce la deuda vencida sin llamadas manuales.", conecta: "Finanzas (cuentas por cobrar)" },
  { slug: "lanzamiento-equipo", destino: "/ventas/r/lanzamiento-equipo", modulo: "ventas", grupo: "Nuevos equipos y productos", titulo: "Lanzamiento de equipo", descripcion: "Plan de lanzamiento de un equipo nuevo: fecha, precio, ficha técnica y pedido de abastecimiento a Logística.", beneficio: "Ordena la salida al mercado de cada equipo nuevo.", conecta: "Logística (abastecimiento)" },

  // ---------------- LOGÍSTICA Y ALMACÉN ----------------
  { slug: "evaluacion-proveedores", destino: "/logistica/evaluacion-proveedores", modulo: "logistica", grupo: "Proveedores y compras", titulo: "Evaluación de proveedores", descripcion: "Puntaje de cada proveedor por plazo de entrega, calidad y cumplimiento, calculado de sus OC.", beneficio: "Compra a quien cumple y reduce reclamos." },
  { slug: "comparar-fletes", destino: "/logistica/comparar-fletes", modulo: "logistica", grupo: "Transporte y flete", titulo: "Comparar fletes", descripcion: "Compara las cotizaciones de flete de un envío y propone la de menor costo por kilo y plazo.", beneficio: "Baja el costo de traslado." },
  { slug: "flota", destino: "/logistica/r/flota", modulo: "logistica", grupo: "Transporte y flete", titulo: "Flota propia", descripcion: "Vehículos de la empresa: kilometraje, mantenimiento, SOAT y revisión técnica con vencimientos.", beneficio: "Evita vehículos parados y multas." },
  { slug: "combustible", destino: "/logistica/r/combustible", modulo: "logistica", grupo: "Transporte y flete", titulo: "Combustible", descripcion: "Abastecimiento de combustible por vehículo y viaje: galones, precio, grifo y costo por kilómetro.", beneficio: "Controla el gasto de combustible y detecta consumos anormales.", conecta: "Finanzas (gastos)" },
  { slug: "rutas", destino: "/logistica/r/rutas", modulo: "logistica", grupo: "Transporte y flete", titulo: "Programación de rutas", descripcion: "Agenda de despachos por día y ruta, juntando envíos al mismo destino.", beneficio: "Menos viajes y menos tiempo de entrega." },
  { slug: "asignacion-personal", destino: "/logistica/r/asignacion-personal", modulo: "logistica", grupo: "Mano de obra de planta", titulo: "Asignación de personal", descripcion: "Asigna trabajadores a carga, transporte y planta por día, con horas por actividad.", beneficio: "Usa mejor la mano de obra y reduce horas muertas.", conecta: "Finanzas (planilla)" },
  { slug: "inventario-fisico", destino: "/logistica/r/inventario-fisico", modulo: "logistica", grupo: "Ingresos y stock", titulo: "Inventario físico", descripcion: "Conteo cíclico por ubicación con diferencias y ajuste aprobado.", beneficio: "Stock del sistema igual al stock real." },
  { slug: "tiempos-proveedor", destino: "/logistica/tiempos-proveedor", modulo: "logistica", grupo: "Seguimiento", titulo: "Tiempos de entrega por proveedor", descripcion: "Días reales entre OC, pago y llegada al almacén, por proveedor y producto.", beneficio: "Planifica compras con plazos reales." },

  // ---------------- PRODUCCIÓN ----------------
  { slug: "no-conformidades", destino: "/produccion/r/no-conformidades", modulo: "produccion", grupo: "Calidad", titulo: "No conformidades", descripcion: "Falla detectada en QC o postventa, causa, acción correctiva y responsable.", beneficio: "La misma falla no se repite.", conecta: "Comercial (postventa)" },
  { slug: "mantenimiento-preventivo", destino: "/produccion/r/mantenimiento-preventivo", modulo: "produccion", grupo: "Máquinas y mantenimiento", titulo: "Mantenimiento preventivo", descripcion: "Plan de mantenimiento de las máquinas de planta con avisos por horas o fecha.", beneficio: "Menos paradas inesperadas." },
  { slug: "paradas-maquina", destino: "/produccion/r/paradas-maquina", modulo: "produccion", grupo: "Máquinas y mantenimiento", titulo: "Paradas de máquina", descripcion: "Registro de paradas con causa y duración, para medir disponibilidad.", beneficio: "Sabe cuánto tiempo pierde cada máquina." },
  { slug: "documentos-fabricacion", destino: "/produccion/r/documentos-fabricacion", modulo: "produccion", grupo: "Documentos técnicos", titulo: "Documentos de fabricación", descripcion: "Planos y lista de piezas por modelo, con versión vigente.", beneficio: "Se fabrica siempre con el plano correcto." },

  // ---------------- FINANZAS ----------------
  { slug: "conciliacion-bancaria", destino: "/finanzas/r/conciliacion-bancaria", modulo: "finanzas", grupo: "Contabilidad", titulo: "Conciliación bancaria", descripcion: "Cruce del estado de cuenta del banco con los pagos y cobros del sistema.", beneficio: "Encuentra diferencias el mismo mes." },
  { slug: "cierre-mensual", destino: "/finanzas/r/cierre-mensual", modulo: "finanzas", grupo: "Contabilidad", titulo: "Cierre contable mensual", descripcion: "Lista de pasos del cierre (cajas, compras, ventas, planilla, IGV) con responsable y fecha.", beneficio: "Cierres completos y a tiempo." },
  { slug: "calendario-tributario", destino: "/finanzas/r/calendario-tributario", modulo: "finanzas", grupo: "Impuestos y declaraciones", titulo: "Calendario tributario", descripcion: "Vencimientos de SUNAT según el último dígito del RUC con avisos previos.", beneficio: "Evita multas por declarar tarde." },
  { slug: "presupuesto-area", destino: "/finanzas/r/presupuesto-area", modulo: "finanzas", grupo: "Presupuesto y control", titulo: "Presupuesto anual por área", descripcion: "Presupuesto de gastos e ingresos por área y mes.", beneficio: "Cada área sabe cuánto puede gastar." },
  { slug: "real-vs-presupuesto", destino: "/finanzas/real-vs-presupuesto", modulo: "finanzas", grupo: "Presupuesto y control", titulo: "Real vs presupuesto", descripcion: "Comparación mensual de lo gastado y vendido contra el presupuesto.", beneficio: "Detecta desvíos antes de que crezcan." },
];

export const funcionNueva = (slug: string): FuncionNueva | undefined => FUNCIONES_NUEVAS.find((f) => f.slug === slug);
