// =====================================================================
// ERP COMBOY VID — Tipos del módulo de Compras
// =====================================================================

export type Rol = "ALMACEN" | "TESORERIA" | "GERENCIA" | "CONTADOR" | "VENTAS";

export type EstadoReq =
  | "PENDIENTE"
  | "ACEPTADO"
  | "OBSERVADO"
  | "COTIZADO"
  | "COMPRADO"
  | "FINALIZADO";

export interface EventoHistorial {
  fecha: string; // ISO
  accion: string;
  /** Rol de negocio (ALMACEN, TESORERIA…). */
  usuario: Rol;
  detalle?: string;
  /** Persona que lo hizo (nombre de su cuenta), desde 2026-12-07. Los eventos anteriores no lo tienen. */
  persona?: string;
  /** Cuenta con la que entró (perfiles.usuario / correo), desde 2026-12-07. */
  cuenta?: string;
}

export interface ItemReq {
  id: string;
  nombre: string;
  cantidad: number;
  unidad: string;
  marca: string;
  caracteristica: string;
  /** Producto del catálogo maestro (productos_maestro.id) y su SKU. */
  productoId?: string;
  sku?: string;
}

/**
 * Movimiento de caja registrado a mano en Reportes › Estados de cuenta (saldo inicial, reposición, transferencia).
 * Los egresos de gastos, compras y adelantos NO se guardan aquí: se leen de esos documentos (lib/estadoCuenta.ts).
 * Tabla contable, tipo MOVIMIENTO_CAJA.
 */
export interface MovimientoCajaManual {
  id: string;
  cuenta: string; // "CAJA CHICA" | "CAJA GENERAL" | "FONDO DE RESERVA"
  fecha: string; // YYYY-MM-DD
  tipo: "INGRESO" | "EGRESO";
  concepto: string;
  documento?: string;
  proveedor?: string;
  monto: number;
  usuario: string;
  creado: string; // ISO
  /** Última edición desde Estado de cuenta: quién, cuándo y cómo era antes. */
  editadoPor?: string;
  editadoEn?: string;
  antes?: string;
}

export interface Requerimiento {
  id: string;
  numero: string; // REQ-ALM-001
  fecha: string; // YYYY-MM-DD
  sede: string;
  solicitante: string;
  motivo: string;
  items: ItemReq[];
  estado: EstadoReq;
  observacion?: string;
  historial: EventoHistorial[];
  /** Usuario que lo emitió (perfiles.usuario). Los REQ antiguos no lo tienen. */
  creadoPor?: string;
  editadoPor?: string;
  editadoEn?: string;
  /** "SUCURSAL": lo emitió el módulo Secocha (REQ-SEC-001); el resto viene de Almacén. */
  origen?: "SUCURSAL";
  /** A quién llega (REQ-SEC: "Almacén Taller Principal (Arequipa)"). */
  destino?: string;
  sucursalId?: string;
  /** Sede que lo emitió (multi-sede): la pone la base al guardar. */
  sedeId?: string;
  /** BIEN (por defecto, los REQ antiguos no lo tienen) o SERVICIO: este último se atiende con una Orden de Servicio. */
  tipo?: TipoRequerimiento;
  /** Solicitudes de cotización enviadas por WhatsApp al asesor de cada proveedor (Tesorería, REQ aceptado). */
  solicitudesCotizacion?: SolicitudCotizacionReq[];
}

export interface SolicitudCotizacionReq {
  proveedorId: string;
  proveedor: string;
  asesor?: string;
  celular: string;
  /** Productos (nombres) pedidos en esa solicitud. */
  productos: string[];
  fecha: string; // ISO
  usuario: string;
}

export type TipoRequerimiento = "BIEN" | "SERVICIO";

export interface ItemPrecio {
  itemReqId: string;
  nombre: string;
  cantidad: number;
  unidad: string;
  marca: string;
  precioUnit: number; // valor unitario: CON IGV si el documento tiene preciosConIgv; si no (anteriores), SIN IGV
  subtotal: number;
  /** Producto del catálogo maestro (productos_maestro.id) y su SKU. */
  productoId?: string;
  sku?: string;
}

export interface Cotizacion {
  id: string;
  numero: string; // Nro de cotización del proveedor
  fechaEmision: string;
  reqId: string;
  reqNumero: string;
  proveedor: string;
  ruc: string;
  /** Precios de las líneas con IGV incluido (Williams 2026-11-14). Los anteriores no lo tienen: valores sin IGV. */
  preciosConIgv?: boolean;
  items: ItemPrecio[];
  subtotal: number;
  igv: number;
  total: number;
  /** Cotización escaneada del proveedor (Williams 2026-11-24). */
  archivos?: ArchivoGasto[];
  /** Registrada desde una lista por proveedor (SC-001-2026): una cotización del proveedor cubre varios REQ. */
  listaId?: string;
  listaNumero?: string;
  /** Proveedor de la base (Logística) y su asesor de ventas. */
  proveedorId?: string;
  asesorVentas?: string;
  estado: "REGISTRADA" | "CON_OC";
  historial: EventoHistorial[];
}

export type FormaPago = "CONTADO" | "CREDITO 15 DIAS" | "CREDITO 30 DIAS" | "CREDITO 60 DIAS" | "ADELANTO 50%";

/**
 * Flujo de compras: EMITIDA -> BANCARIZADA -> FACTURADA (fin).
 * EN_GUIA / FINALIZADA quedan solo para OC antiguas (guía y V°B° de almacén ya no son parte del flujo).
 */
export type EstadoOC = "EMITIDA" | "BANCARIZADA" | "FACTURADA" | "EN_GUIA" | "FINALIZADA" | "APROBADA";

export type TipoBancarizacion = "EFECTIVO" | "DEPÓSITO A CUENTA" | "TRANSFERENCIA" | "DETRACCIÓN" | "TRANSFERENCIA BCP" | "YAPE" | "BBVA" | "INTERBANK";

/** Pago de la OC o del gasto por el sistema financiero (bancarización). */
/** Voucher / constancia bancaria adjunta (bucket tesoreria). */
export interface AdjuntoOperacion {
  ruta: string;
  nombre: string;
  tipo: string;
}

export interface Bancarizacion {
  tipo: TipoBancarizacion;
  nroOperacion?: string;
  /** Voucher o constancia del banco: obligatorio desde S/ 2,000 o US$ 500 (lib/operacion.ts). */
  adjunto?: AdjuntoOperacion;
  fecha: string; // YYYY-MM-DD
  caja: string; // CAJA GENERAL, CAJA CHICA…
}

/** Foto de guía de remisión tomada por el almacenero con la app Android. */
export interface FotoGuia {
  /** Ruta en el bucket "guias": <ocId>/<fecha>.jpg */
  ruta: string;
  fecha: string;
  usuario: string;
  /** false mientras la foto solo está en el celular (sin señal). */
  subida: boolean;
}

export interface OrdenCompra {
  id: string;
  numero: string; // OC-2026-0001
  fecha: string;
  cotizacionId: string;
  cotizacionNumero: string;
  reqId: string;
  reqNumero: string;
  proveedor: string;
  ruc: string;
  formaPago: FormaPago;
  tiempoEntrega: string;
  lugarEntrega: string;
  /** Almacén donde ingresa la mercadería (repuestos) al dar el V°B°. */
  almacenIngreso?: string;
  /** Precios de las líneas con IGV incluido (Williams 2026-11-14). Los anteriores no lo tienen: valores sin IGV. */
  preciosConIgv?: boolean;
  items: ItemPrecio[];
  subtotal: number;
  igv: number;
  total: number;
  estado: EstadoOC;
  vistoBueno?: VistoBueno;
  // Comprobante de pago y origen (cuenta_origen_pago, voucher_url, voucher_monto)
  cuentaOrigenPago?: CuentaOrigenPago;
  /** Caja de la que sale el pago (tabla cajas). */
  caja?: string;
  bancarizacion?: Bancarizacion;
  /** OC emitida desde "Registrar gasto / compra" (sin cotización): id del gasto en Facturas. */
  gastoId?: string;
  /** OC generada desde una "Compra con ingreso a stock" (nace APROBADA y ya ingresada a almacén). */
  compraId?: string;
  /** Almacén ya registró el ingreso de esta OC (Almacén › Ingresos). */
  ingresadaAlmacen?: boolean;
  voucherUrl?: string; // ruta en Supabase Storage: bucket "tesoreria", carpeta vouchers/
  voucherNombre?: string;
  voucherTipo?: string;
  voucherMonto?: number;
  /** Documento del proveedor escaneado al emitir la OC (factura, proforma o cotización), Williams 2026-11-24. */
  archivos?: ArchivoGasto[];
  historial: EventoHistorial[];
  /** Fotos de la guía física tomadas con el celular (bucket "guias" de Supabase Storage, ver lib/movil/fotosGuia.ts). */
  fotosGuia?: FotoGuia[];
  /** Compra de fuera de Arequipa: guía de la agencia de transporte (Logística › Seguimiento, Williams 2026-12-07). */
  transporte?: TransporteCompra;
  /** Recepciones de Almacén contra esta OC (fase 3, 2026-12-07): puede llegar en varias entregas. */
  recepciones?: RecepcionOC[];
  /** Almacén cerró la recepción con faltante (lo que no llegó ya no se espera). */
  recepcionCerrada?: { fecha: string; motivo: string; persona?: string };
  /** Finanzas programó la fecha de pago (Programación de pagos, fase 3). Sin esto se usa la forma de pago. */
  pagoProgramado?: { fecha: string; nota?: string; persona?: string };
}

/** Una entrega recibida en Almacén contra una OC. */
export interface RecepcionOC {
  fecha: string;
  sede: string;
  lote?: string;
  persona?: string;
  items: { nombre: string; unidad: string; cantidad: number; productoId?: string }[];
}

/**
 * Guía de transporte de una compra traída de fuera de Arequipa. El costo del envío se suma al precio de compra
 * (SQL 20270116: flete prorrateado por línea) para que Comercial vea el costo puesto en Arequipa.
 */
export interface TransporteCompra {
  /** true = la compra viene de otra ciudad y exige guía; false = compra local (Arequipa). */
  fueraArequipa: boolean;
  /** Ciudad de origen del envío (Lima, Juliaca…). */
  origen?: string;
  codigoGuia?: string;
  /** Foto o PDF de la guía (Storage tesoreria o base64, igual que los bauchers). */
  archivo?: string;
  archivoNombre?: string;
  pesoKg?: number;
  paquetes?: number;
  detalle?: string;
  empresa?: string;
  fechaEnvio?: string;
  /** Costo pagado por el envío. */
  costo?: number;
  /** El costo incluye IGV (por defecto sí). */
  conIgv?: boolean;
  registradoPor?: string;
  registradoEn?: string;
}

/**
 * Orden de Servicio (OS-001-2026): mismos datos que la OC, para servicios (no ingresa a almacén).
 * Tabla compras, tipo 'orden_servicio'. Flujo: PENDIENTE -> APROBADA (Gerencia) | ANULADA.
 */
export type EstadoOS = "PENDIENTE" | "APROBADA" | "ANULADA";

export interface ItemServicio {
  id: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
  precioUnit: number; // valor unitario: CON IGV si la OS tiene preciosConIgv; si no (anteriores), SIN IGV
  subtotal: number;
  /** Si la línea es un producto del catálogo maestro. */
  productoId?: string;
  sku?: string;
  /** false: servicio en texto libre (OS de Registrar gasto), no viene del catálogo. */
  esCatalogo?: boolean;
}

export interface OrdenServicio {
  id: string;
  numero: string; // OS-001-2026
  fecha: string;
  proveedor: string;
  ruc: string;
  concepto: string;
  /** Precios de las líneas con IGV incluido (Williams 2026-11-14). Los anteriores no lo tienen: valores sin IGV. */
  preciosConIgv?: boolean;
  items: ItemServicio[];
  subtotal: number;
  igv: number;
  total: number;
  /** Condición de pago (mismas opciones que la OC). */
  formaPago: FormaPago;
  lugarServicio?: string;
  plazo?: string;
  estado: EstadoOS;
  /** De dónde se generó: requerimiento tipo SERVICIO, gasto de Tesorería, compra con ingreso a stock o a mano. */
  origen: "REQUERIMIENTO" | "GASTO" | "COMPRA" | "MANUAL";
  reqId?: string;
  reqNumero?: string;
  gastoId?: string;
  gastoNumero?: string;
  compraId?: string;
  compraNumero?: string;
  /** Adjunto (cotización del proveedor, contrato…): "sb:tesoreria/<ruta>" o base64 antiguo. */
  adjunto?: string;
  adjuntoNombre?: string;
  observacion?: string;
  aprobadoPor?: string;
  motivoAnulacion?: string;
  creadoPor?: string;
  historial: EventoHistorial[];
}

/** Cuenta de la que sale el pago de una OC (se guarda como enum). */
export type CuentaOrigenPago = "caja_general" | "caja_chica" | "fondo_reserva" | "prestamo" | "credito" | "otros";

export type TipoComprobante = "FACTURA" | "DECLARACION_JURADA";

export interface Factura {
  id: string;
  /** Código GST-001-2026 (solo gastos de Tesorería). */
  codigo?: string;
  tipo: TipoComprobante;
  numero: string; // F001-00001234 o DJ-001
  fecha: string;
  fechaVencimiento: string;
  ocId: string;
  ocNumero: string;
  reqId: string;
  reqNumero: string;
  proveedor: string;
  ruc: string; // en DJ: DNI del vendedor
  subtotal: number;
  igv: number;
  total: number;
  estadoPago: "POR_PAGAR" | "PAGADA";
  /** Caja de la que salió el pago (al marcarla PAGADA). */
  caja?: string;
  bancarizacion?: Bancarizacion;
  // Solo DJ
  motivoSinComprobante?: string;
  aprobadoPor?: string;
  historial: EventoHistorial[];
  // ---- Gasto / servicio de Tesorería (sin OC ni ingreso a stock) ----
  esGastoTesoreria?: boolean;
  tipoGasto?: TipoGasto;
  descripcion?: string;
  comprobanteGasto?: ComprobanteGasto;
  detraccionPorc?: number; // % de detracción (4, 10, 12)
  detraccionMonto?: number;
  netoPagar?: number; // total - detracción - retención
  /** Retención de 4ta categoría (RHE por más de S/ 1,500): 8 %. */
  retencionPorc?: number;
  retencionMonto?: number;
  /** Recibo de servicios públicos: N° de suministro. */
  suministro?: string;
  /** Cotización emitida por el proveedor (su N°) o, si no la entregó, código interno COT-PROV-0001-2026. */
  cotizacionProveedor?: string;
  /** true: el N° lo generó el sistema porque no había cotización del proveedor. */
  cotizacionAuto?: boolean;
  /**
   * Gasto en dólares: el comprobante es en US$ (totalUsd) y el ERP lo registra en soles con el tipo de cambio
   * (total = totalUsd × tipoCambio). Sin moneda: soles.
   */
  moneda?: "PEN" | "USD";
  tipoCambio?: number;
  totalUsd?: number;
  /** Notas de crédito (restan) y de débito (suman) del proveedor vinculadas a este gasto. */
  notas?: NotaGasto[];
  /** Total del comprobante original, antes de aplicar notas. */
  totalOriginal?: number;
  archivos?: ArchivoGasto[];
  /**
   * DJ automática de sustento (Williams 2026-11-13): solo el gasto marcado "Sin comprobante" lleva su declaración
   * jurada (DJ-0042); con factura / boleta / otro comprobante no. En los gastos con comprobante DJ el N° es `numero`.
   */
  djNumero?: string;
  /** Declaración jurada de gasto: PENDIENTE (recién emitida), ENVIADA (a Gerencia), APROBADA. */
  djEstado?: "PENDIENTE" | "ENVIADA" | "APROBADA";
  /** Solo en la vista de Declaraciones: la DJ es de una compra con ingreso a stock (compras_directas), no de un gasto. */
  compraDirecta?: boolean;
  /** Usuario que registró el gasto (perfiles.usuario). Los antiguos no lo tienen. */
  creadoPor?: string;
  editadoPor?: string;
  editadoEn?: string;
}

export type TipoGasto =
  | "REPRESENTACION"
  | "SERVICIO_BASICO"
  | "TRANSPORTE"
  | "COMPRA_SIN_REQ"
  | "SERV_PROFESIONALES"
  | "SERV_TERCEROS"
  | "MANO_OBRA"
  | "ALQUILER"
  | "MANTENIMIENTO"
  | "OTROS"
  | "PLANILLA";
/** Comprobantes SUNAT de "Registrar gasto / compra". RECIBO queda solo para registros antiguos (y egresos de planilla). */
export type ComprobanteGasto =
  | "FACTURA"
  | "BOLETA"
  | "RXH"
  | "SERVICIO_PUBLICO"
  | "ARRENDAMIENTO"
  | "LIQUIDACION_COMPRA"
  | "TICKET"
  | "NOTA_VENTA"
  | "DJ"
  | "TRANSPORTE_GUIA"
  | "SIN_COMPROBANTE"
  | "RECIBO";
/** Nota de crédito / débito electrónica del proveedor aplicada a un gasto (resta o suma a su total). */
export interface NotaGasto {
  tipo: "CREDITO" | "DEBITO";
  numero: string; // FC01-45
  fecha: string;
  /** Monto en soles (con IGV si el gasto es factura). */
  monto: number;
  /** Monto en US$ si el gasto es en dólares. */
  montoUsd?: number;
  motivo?: string;
  archivo?: ArchivoGasto;
  registradoPor?: string;
  registradoEn: string;
}

export interface ArchivoGasto {
  tipo: "FACTURA" | "GUIA" | "COTIZACION";
  nombre: string;
  mime: string;
  dataUrl: string;
}

export interface Guia {
  id: string;
  numero: string; // T001-000123
  fecha: string;
  facturaId: string;
  facturaNumero: string;
  ocId: string;
  ocNumero: string;
  reqId: string;
  archivoNombre: string;
  archivoTipo: string;
  archivoDataUrl: string;
  estado: "PENDIENTE_VB" | "OBSERVADA" | "CONFORME";
  historial: EventoHistorial[];
}

export interface VistoBueno {
  fecha: string;
  recibidoPor: string;
  observaciones: string;
}

export type TipoDoc = "REQ" | "COTI" | "OC" | "FACTURA" | "GUIA";

// =====================================================================
// Módulo de Planilla — Trabajadores
// =====================================================================

export type TipoSueldo = "DIARIO" | "SEMANAL" | "QUINCENAL" | "MENSUAL" | "POR_HORA" | "POR_CONTRATO";

/** Cada cuánto se le paga: SEMANAL (planilla de la semana, por defecto) o MENSUAL (planilla del mes). */
export type FrecuenciaPago = "SEMANAL" | "MENSUAL";

export type TipoAfp = "AFP_INTEGRA" | "AFP_PRIMA" | "AFP_HABITAT" | "AFP_PROFUTURO" | "ONP" | "SIN";

export interface Trabajador {
  id: string; // N° de huella del reloj biométrico
  nombre: string;
  dni: string;
  cargo: string;
  fechaIngreso: string; // YYYY-MM-DD
  sueldo: number; // monto según tipoSueldo
  tipoSueldo: TipoSueldo;
  frecuenciaPago?: FrecuenciaPago; // sin dato = SEMANAL (registros antiguos)
  afpTipo: TipoAfp;
  afpPorcentaje: number; // ej. 13
  activo: boolean;
  // ---- Ficha del trabajador (opcionales: los registros antiguos no los tienen) ----
  fechaNacimiento?: string; // YYYY-MM-DD (la edad se calcula)
  sede?: string; // lib/empresa.ts SEDES
  areaTrabajo?: string; // área de trabajo (texto libre: Producción, Logística, Almacén…)
  nroAfiliacion?: string; // CUSPP / N° de afiliación AFP u ONP
  direccion?: string;
  celular?: string;
  email?: string;
  estadoCivil?: EstadoCivil;
  nroHijos?: number;
  emergenciaNombre?: string;
  emergenciaParentesco?: string;
  emergenciaCelular?: string;
  observacionesMedicas?: string; // alergias, condiciones
  fechaBaja?: string; // YYYY-MM-DD (al dar de baja)
  motivoBaja?: string;
  // ---- Datos de RENIEC (botón Verificar junto al DNI; `nombre` guarda el nombre completo) ----
  nombres?: string;
  apellidoPaterno?: string;
  apellidoMaterno?: string;
  /** ISO: cuándo se verificó el DNI en RENIEC (vacío = ingresado a mano). */
  dniVerificadoAt?: string;
  // ---- Cuenta bancaria para el pago (en planilla.data; no hay tabla trabajadores) ----
  bancoNombre?: string; // BCP, BBVA, Interbank…
  bancoTipoCuenta?: "Ahorros" | "Corriente";
  bancoNumeroCuenta?: string; // solo dígitos
  bancoCci?: string; // 20 dígitos
  bancoTitular?: string; // si la cuenta no es del trabajador
  // ---- Contratista (mismo maestro, pero fuera de la planilla diaria) ----
  esContratista?: boolean; // también cuenta cargo "Contratista" o tipoSueldo POR_CONTRATO
  ruc?: string; // RUC del contratista (11 dígitos); el DNI va en dni
  tipoServicio?: ServicioContratista;
  empresa?: string;
  fechaFinContrato?: string; // inicio = fechaIngreso; monto contratado = sueldo
  formaPagoContrato?: string;
}

export type ServicioContratista = "ASESORIA" | "TRAMITE" | "CONSTRUCCION" | "IMPLEMENTACION" | "OTRO";

export type EstadoCivil = "SOLTERO" | "CASADO" | "CONVIVIENTE" | "DIVORCIADO" | "VIUDO";

/** Huellas del reloj que pertenecen a otro trabajador (duplicados unidos): huella -> N° del trabajador. */
export type AliasHuellas = Record<string, string>;

// ---- Liquidación flexible de la planilla del periodo ----
export type ModoLiquidacion = "DIAS" | "HORAS" | "DIAS_HORAS";

/** Ajuste manual de un trabajador en el periodo (sin ajuste se usa lo del reloj). */
export interface AjusteLiquidacion {
  dias?: number; // entero
  horas?: number; // modo HORAS
  horasExtra?: number; // modo DÍAS + HORAS
}

/** Configuración y ajustes de la planilla de un periodo (un registro por periodo). */
export interface LiquidacionPeriodo {
  id: string; // periodo normalizado
  periodo: string;
  modo: ModoLiquidacion;
  horasJornada: number; // sueldo_hora = sueldo_diario / horasJornada (8)
  recargoExtra: number; // % sobre la hora en horas extra (0 = sin recargo)
  ajustes: Record<string, AjusteLiquidacion>; // N° trabajador -> ajuste
}

// ---- Contratistas / concesiones (servicios externos a terceros) ----
export type TipoServicioContratista =
  | "ASESORIA"
  | "GESTION_TRAMITE"
  | "CONSTRUCCION"
  | "IMPLEMENTACION_EQUIPO"
  | "SISTEMA"
  | "SERVICIO_BASICO"
  | "OTRO";

export interface ComprobanteContratista {
  /** Lista SUNAT de lib/comprobantes.ts; "RH" y "OTRO" quedan de registros antiguos. */
  tipo: ComprobanteGasto | "RH" | "OTRO";
  numero: string;
  monto: number;
  fecha: string;
}

export interface PagoContratista {
  fecha: string;
  monto: number;
  medio: string; // EFECTIVO, TRANSFERENCIA...
  caja?: string; // de qué caja salió el dinero
  nota?: string;
}

export interface ConcesionContratista {
  id: string;
  /** Código RCT-001-2026. */
  codigo?: string;
  razonSocial: string;
  ruc: string;
  representante: string;
  celular: string;
  tipoServicio: TipoServicioContratista;
  descripcion: string;
  sede: string;
  fecha_inicio: string;
  fecha_fin: string;
  monto_total: number;
  adelanto: number;
  cajaAdelanto?: string; // de qué caja salió el adelanto
  saldo: number; // monto_total - adelanto - pagos
  estado: "ACTIVO" | "FINALIZADO" | "ANULADO";
  comprobantes: ComprobanteContratista[];
  pagos?: PagoContratista[]; // pagos posteriores al adelanto
  observaciones: string;
  created_at?: string;
}

// =====================================================================
// Compras directas y stock de almacén
// =====================================================================

/** Opción de compra del proveedor para un producto: 1 = primera opción, 2 = segunda, 3 = tercera. */
export type OpcionProveedor = 1 | 2 | 3;

export interface ProductoProveedor {
  /** Producto del catálogo maestro (nombre oficial) o un rubro (p. ej. PERNOS). */
  nombre: string;
  opcion: OpcionProveedor;
  /** Producto del catálogo maestro (productos_maestro.id) y su SKU: así se cruza con los REQ. */
  productoId?: string;
  sku?: string;
}

/**
 * Proveedor (documento tipo 'proveedor' de public.compras). Base ÚNICA para Arequipa y Secocha.
 * Los proveedores creados desde "Registrar compra" solo tienen RUC y razón social; el resto se completa
 * en Logística > Base de proveedores.
 */
export interface Proveedor {
  id: string;
  razonSocial: string;
  ruc: string;
  asesorVentas?: string;
  /** Teléfono / celular de contacto. */
  contacto?: string;
  correo?: string;
  direccion?: string;
  /** Productos que vende, cada uno con su número de opción. */
  productos?: ProductoProveedor[];
  estado?: "ACTIVO" | "INACTIVO";
  creadoEn?: string;
  /** Sede que lo registró (solo informativo: la base es compartida). */
  sedeId?: string;
  /** RUC (por defecto, registros antiguos) / DNI / CE / PASAPORTE. El número va en `ruc` en todos los casos. */
  tipoDoc?: "RUC" | "DNI" | "CE" | "PASAPORTE";
  /** Persona natural con DNI (RENIEC): razonSocial guarda el nombre completo. */
  nombres?: string;
  apellidoPaterno?: string;
  apellidoMaterno?: string;
  dniVerificadoAt?: string;
}

/** Mismos tipos que el gasto sin stock (lib/comprobantes.ts). */
export type TipoComprobanteCompra = ComprobanteGasto;

export interface ItemCompra {
  id: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  precioUnit: number; // con IGV incluido (preciosConIgv) · compras anteriores: FACTURA sin IGV, BOLETA con IGV
  subtotal: number; // cantidad × precioUnit (mismo criterio que precioUnit)
}

/** Orden que se emite junto con un gasto o una compra en "Registrar gasto": una sola por registro. */
export type OrdenAGenerar = "NINGUNA" | "OC" | "OS";

/** Pago de una compra con ingreso a stock: la cuenta de origen va en `Compra.caja`. */
export interface PagoCompra {
  formaPago: "CONTADO" | "CREDITO";
  estado: "PAGADO" | "PENDIENTE";
  fechaVencimiento: string; // YYYY-MM-DD
  /** Tipo, N° de operación y fecha de pago: solo si está PAGADO. */
  bancarizacion?: Bancarizacion;
  observaciones?: string;
}

export interface Compra {
  id: string;
  fecha: string; // YYYY-MM-DD (se muestra DD/MM/YYYY)
  proveedorId: string;
  proveedor: string;
  ruc: string;
  tipoComprobante: TipoComprobanteCompra;
  numero: string; // F001-00001234 / B001-00000456
  sede: string; // almacén donde ingresa
  caja?: string; // de qué cuenta se pagó ("CAJA GENERAL"…)
  /** Comprobante de pago y origen (las compras antiguas solo tienen `caja`). */
  pago?: PagoCompra;
  /** OC generada al registrar la compra ("Generar Orden de Compra OC"). */
  ordenCompraId?: string;
  ordenCompraNumero?: string;
  /** OS generada al registrar la compra ("Generar Orden de Servicio OS"); una compra lleva OC u OS, no las dos. */
  ordenServicioId?: string;
  ordenServicioNumero?: string;
  /** DJ automática (Williams 2026-11-13): compra marcada "Sin comprobante" lleva su declaración jurada (DJ-0042). */
  djNumero?: string;
  djEstado?: "PENDIENTE" | "ENVIADA" | "APROBADA";
  aprobadoPor?: string;
  /** Precios de las líneas con IGV incluido (Williams 2026-11-14). Los anteriores no lo tienen: valores sin IGV. */
  preciosConIgv?: boolean;
  /** Comprobante / guía escaneados (Williams 2026-11-24): mismo formato que los adjuntos de un gasto. */
  archivos?: ArchivoGasto[];
  /** Compra en dólares (escaneada): precios ya en soles con este tipo de cambio. */
  moneda?: "PEN" | "USD";
  tipoCambio?: number;
  items: ItemCompra[];
  subtotal: number;
  igv: number;
  total: number;
  historial: EventoHistorial[];
  /** Usuario que la registró (perfiles.usuario). Las antiguas no lo tienen. */
  creadoPor?: string;
  editadoPor?: string;
  editadoEn?: string;
}

export interface StockItem {
  id: string;
  sede: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  costoUnit: number; // último costo: sin IGV (factura / OC) o con IGV (boleta, sin crédito fiscal)
  actualizado: string; // ISO
  /** Stock mínimo (fase 3, 2026-12-07): al llegar a este saldo avisa y propone el requerimiento. */
  minimo?: number;
  /** Producto del catálogo maestro (productos_maestro.id) y su SKU. */
  productoId?: string;
  sku?: string;
}

/** Kardex de almacén: cada entrada / salida de un producto con su saldo. */
export type TipoKardex = "SALDO_INICIAL" | "INGRESO" | "SALIDA-VENTA" | "SALIDA-PRODUCCION" | "TRANSFERENCIA" | "AJUSTE";

export interface MovimientoKardex {
  id: string;
  fecha: string; // ISO
  sede: string;
  stock_id?: string;
  producto: string;
  unidad: string;
  tipo_movimiento: TipoKardex;
  documento: string; // OC / factura / OD / VPI / import
  chasis?: string; // SALIDA-PRODUCCION: chasis u OT
  motivo?: string;
  cantidad: number; // + entra / - sale
  saldo: number; // stock del producto en la sede después del movimiento
  usuario: string;
}

/** Vale de Producción Interno (retiro de repuestos para producción / mantenimiento / taller). */
export interface ValeProduccion {
  id: string; // VPI-000001
  fecha: string; // ISO
  stock_id: string;
  sede: string;
  producto: string;
  unidad: string;
  cantidad: number;
  chasis_ot: string | null; // null = consumo general de taller (no va al costo de un equipo)
  op_id?: string | null;
  equipo_id?: string | null;
  motivo: string;
  solicitante: string;
  autoriza: string;
  usuario: string;
  saldo: number;
}

// =====================================================================
// Asistencia por periodo (DÍAS / TARD. de la planilla)
// Solo se escribe con Importar asistencia (RELOJ) o el Módulo Creador (CREADOR).
// =====================================================================

export type OrigenEdicion = "RELOJ" | "CREADOR" | "SISTEMA";

export interface DiaJustificado {
  fecha: string; // YYYY-MM-DD
  motivo: string;
  usuario?: string | null;
  en?: string; // ISO
}

export interface AsistenciaPeriodo {
  id: string; // `${periodo}|${trabajador}`
  periodo: string; // normalizado: "SEMANA 14 - ABRIL 2026"
  trabajador: string; // N° de huella
  dias: number;
  horas?: number; // horas trabajadas según el reloj (sin dato: dias × 9)
  tardanzas: number; // días con entrada después de las 08:20
  /** Marcas del reloj por día: "2026-10-05" -> ["08:14:41|E", "14:04:42|S"] (importaciones desde 2026-11-27). */
  detalle?: Record<string, string[]> | null;
  /** Días agregados a mano con contraseña: cuentan como asistidos en el sueldo (solo se agregan, nunca se quitan). */
  justificados?: DiaJustificado[];
  origen_edicion: OrigenEdicion;
  updated_by: string | null; // usuario (auth.uid) que hizo el último cambio
  updated_by_creator_id: string | null; // solo en ediciones manuales del creador
  fecha: string; // ISO
}

// =====================================================================
// VENTAS: Nota de Pedido -> Aprobada -> Factura/Boleta -> Orden de Despacho -> Cobro
// (documentos JSON en la tabla public.ventas; despachos en public.almacen)
// =====================================================================

/** CODIGO: cliente de Secocha sin RUC/DNI; el código lo designa el usuario y sirve de N° en cotización y NP. */
export type TipoDocCliente = "DNI" | "RUC" | "CE" | "PASAPORTE" | "CODIGO";

export interface Cliente {
  id: string;
  tipoDoc: TipoDocCliente;
  numDoc: string;
  razonSocial: string;
  direccionFiscal: string;
  direccionesEntrega: string[]; // obras / puntos de entrega
  telefono: string;
  email: string;
  contacto: string;
  condPagoId: string; // condición de pago por defecto
  lineaCredito: number; // S/ (0 = sin línea)
  estado: "ACTIVO" | "INACTIVO";
  created_at: string;
  /** Labor minera / unidad donde opera el cliente. */
  laborMinera?: string;
  /** Clasificación comercial (lista editable: A1, VIP, DISTRIBUIDOR, NORMAL, NUEVO…). */
  clasificacion?: string;
  /** Tipo de cliente para el precio de venta (código de tipos_cliente: DISTRIBUIDOR, MINERA_CORPORATIVA, CLIENTE_FINAL…). */
  tipoPrecio?: string;
  /** Sede que lo registró (solo informativo: la base es compartida). */
  sedeId?: string;
  /** Secocha: nombre comercial que sale en cotización y nota de pedido aunque el cliente ya tenga RUC y razón social formal. */
  nombreComercial?: string;
  // ---- Persona con DNI (RENIEC vía Decolecta): razonSocial guarda el nombre completo ----
  nombres?: string;
  apellidoPaterno?: string;
  apellidoMaterno?: string;
  /** ISO: cuándo se verificó el DNI en RENIEC (vacío = ingresado a mano). */
  dniVerificadoAt?: string;
}

/** Clasificación de clientes (documento tipo 'clasificacion_cliente' de public.ventas). */
export interface ClasificacionCliente {
  id: string;
  nombre: string;
  orden: number;
}

/** CONTADO (efectivo, transferencia, Yape...), CREDITO (pide días y calcula el vencimiento), PERSONALIZADO (días y detalle libres). */
export type TipoCondicionPago = "CONTADO" | "CREDITO" | "PERSONALIZADO";

/** Tabla public.condiciones_pago. */
export interface CondicionPago {
  id: string;
  codigo: string; // EFECTIVO, CRED30, ...
  nombre: string;
  tipo: TipoCondicionPago;
  medio?: string; // EFECTIVO, TRANSFERENCIA, DEPOSITO, YAPE, PLIN, TARJETA
  dias: number; // días de crédito por defecto (0 = contado)
  porcentajeInicial: number; // % a pagar al emitir (adelanto)
  contraentrega: boolean;
  activo: boolean;
  orden?: number;
}

/**
 * Datos de un equipo (formato "Equipo" de la Nota de Pedido, Williams 2026-12-06). Si la línea lo tiene, el
 * comprobante electrónico y la guía de remisión lo llevan junto a la descripción. Las líneas de repuestos no lo tienen.
 */
export interface DatosEquipo {
  nombre: string; // REMOLCADOR DE CARRO MINERO ECO MINE 3000
  color: string; // AZUL
  motor: string; // 300/RONCO (motor/marca)
  serie: string; // WH174MN-2 29462712
  capacidad: string; // 4TN
}

/** Línea de venta: con medidas se calcula por m² (ancho × alto × cantidad); sin medidas, por unidad. */
export interface LineaVenta {
  id: string;
  productoNombre: string; // de Almacén (stock) o libre
  descripcion: string; // "Vidrio templado incoloro 8mm"
  unidad: string; // M2, UND, ...
  ancho: number; // metros
  alto: number; // metros
  m2: number; // ancho × alto × cantidad (0 si no tiene medidas)
  cantidad: number;
  precio: number; // por m² si tiene medidas, si no por unidad. Con IGV si el documento tiene preciosConIgv; si no, sin IGV
  total: number; // cantidad × precio (mismo criterio que precio)
  /** Formato equipo: si existe, la línea se imprime y se envía con estos datos. */
  equipo?: DatosEquipo;
}

/** PENDIENTE_COSTEO: NP creada al aceptar un requerimiento / derivación de Secocha; Ventas pone los costos y pasa a PENDIENTE. */
export type EstadoNP = "PENDIENTE_COSTEO" | "PENDIENTE" | "APROBADA" | "FACTURADA" | "ANULADA";

/** Documento de Secocha que originó la NP (y su OD): REQ-SEC o venta derivada. */
export interface OrigenSecocha {
  tipo: "REQ" | "DERIVACION";
  /** id de la fila en la tabla sucursal (req / derivacion). */
  id: string;
  /** REQ-SEC-001 · OD-VTA-SEC-001-2026 */
  numero: string;
  sede: string;
}

/** Material del REQ-SEC con su precio unitario (ya incluye todo: sin utilidad ni mano de obra aparte). */
export interface ItemCosteoNP {
  lineaId: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
  precio_unitario: number;
}

/** Costeo de la NP de Secocha: suma de cantidad × precio unitario = subtotal (sin IGV, traslado interno). */
export interface CostosNP {
  req_id: string; // REQ-SEC-002
  np_id: string; // NP-0014
  cliente: string;
  items: ItemCosteoNP[];
  total: number;
}

export interface NotaPedido {
  id: string;
  numero: string; // NP-0001
  fecha: string;
  clienteId: string;
  cliente: string;
  clienteDoc: string;
  condPagoId: string; // id de public.condiciones_pago
  condPagoNombre: string;
  diasCredito?: number; // crédito / personalizado
  fechaVencimiento?: string; // fecha + días de crédito (automática)
  condPagoDetalle?: string; // personalizado: "50% adelanto, saldo contra entrega"...
  validezDias: number;
  fechaEntrega: string;
  lugarObra: string;
  vendedor: string; // usuario logueado
  items: LineaVenta[];
  conIgv: boolean;
  /** Precios de las líneas con IGV incluido (Williams 2026-11-14). Las NP anteriores no lo tienen: precios sin IGV. */
  preciosConIgv?: boolean;
  descuento: number; // S/ sobre el subtotal (sobre el total con IGV si preciosConIgv)
  subtotal: number;
  igv: number;
  total: number;
  estado: EstadoNP;
  observaciones: string;
  comprobanteId?: string;
  /** Orden de despacho creada al aprobar la NP (y sus datos de despacho). */
  odId?: string;
  odNumero?: string;
  despacho?: DatosDespacho;
  /** Secocha: origen=SECOCHA, origenId = número del documento (REQ-SEC-001) y sus costos. */
  origen?: "SECOCHA";
  origenId?: string;
  origenSecocha?: OrigenSecocha;
  costos?: CostosNP;
  /** Cobrado a cuenta de la NP aprobada (cuentas por cobrar sin comprobante del sistema). */
  cobrado?: number;
  /** Comprobante emitido en un sistema externo (aún no hay conexión con SUNAT). */
  comprobanteExterno?: ComprobanteExterno;
  /** Secocha: constancia de no adeudo emitida al completar el pago (Williams 2026-12-08). */
  constanciaNoAdeudo?: ConstanciaNoAdeudo;
  historial: EventoHistorial[];
  editadoPor?: string;
  editadoEn?: string;
}

export type TipoComprobanteExterno = "FACTURA" | "BOLETA" | "NOTA_VENTA" | "RECIBO" | "OTRO";

/** Comprobante de la venta hecho fuera del ERP (facturador SUNAT u otro sistema). */
export interface ComprobanteExterno {
  tipo: TipoComprobanteExterno;
  numero: string; // F001-00001234
  fecha: string;
  registradoPor: string;
  registradoEn: string;
}

export type TipoComprobanteVenta = "FACTURA" | "BOLETA" | "NOTA_CREDITO" | "NOTA_DEBITO";
/** NO_ENVIADO (aún no se manda) · ENVIADO (en el PSE, esperando a SUNAT) · ACEPTADO / OBSERVADO (válido) · RECHAZADO · EXCEPCION (no recibido, reenviar) · ANULADO (baja aceptada). */
export type EstadoSunat = "NO_ENVIADO" | "ENVIADO" | "ACEPTADO" | "OBSERVADO" | "RECHAZADO" | "EXCEPCION" | "ANULADO";
export type FormaPagoVenta = "CONTADO" | "CREDITO" | "CREDITO_CUOTAS";

/** Datos de la respuesta del PSE (Nubefact): número con el que se registró y enlaces del PDF / XML / CDR. */
export interface DatosSunatPse {
  hash: string;
  codigo: string;
  descripcion: string;
  entorno: "beta" | "produccion";
  fecha: string;
  numero?: string;
  enlacePdf?: string;
  enlaceXml?: string;
  enlaceCdr?: string;
}

/** Línea de la guía: qué se traslada (sin precios). */
export interface ItemGuia {
  id: string;
  /** Código del producto (SKU del catálogo). Si va vacío, el envío usa 001, 002… (SUNAT no lo acepta en blanco). */
  codigo?: string;
  descripcion: string;
  unidad: string;
  cantidad: number;
  /** Datos del equipo (si el producto trasladado es un equipo). */
  equipo?: DatosEquipo;
}

/** Guía de Remisión Remitente electrónica (Ventas, serie T005). */
export interface GuiaRemision {
  id: string;
  serie: string; // T005 (Secocha: T002)
  numero: string; // T005-0001
  fecha: string; // emisión AAAA-MM-DD
  fechaTraslado: string; // inicio del traslado AAAA-MM-DD
  clienteId: string;
  cliente: string; // destinatario
  clienteDoc: string; // "RUC 20123456789" / "DNI 12345678"
  /** Comprobante de venta relacionado (opcional). */
  comprobanteId?: string;
  comprobanteNumero?: string;
  /** Catálogo 20: 01 venta, 02 compra, 04 traslado entre establecimientos, 13 otros, 14 venta sujeta a confirmación. */
  motivoTraslado: string;
  /** Catálogo 18: 01 transporte público (empresa transportista), 02 transporte privado (vehículo propio). */
  modalidad: "01" | "02";
  transportistaRuc: string;
  transportistaNombre: string;
  placa: string;
  conductorDni: string;
  conductorNombres: string;
  conductorApellidos: string;
  conductorLicencia: string;
  partidaUbigeo: string;
  partidaDireccion: string;
  llegadaUbigeo: string;
  llegadaDireccion: string;
  pesoKg: number;
  bultos: number;
  items: ItemGuia[];
  observaciones: string;
  estado: "EMITIDA" | "ANULADA";
  estadoSunat: EstadoSunat;
  sunat?: DatosSunatPse;
  vendedor: string;
  historial: EventoHistorial[];
}

export interface Cuota {
  n: number;
  fecha: string;
  monto: number;
}

export interface ComprobanteVenta {
  id: string;
  /** Lugar de entrega y agencia para la Orden de Despacho. */
  despacho?: DatosDespacho;
  tipo: TipoComprobanteVenta;
  serie: string; // F001 / B001
  numero: string; // F001-0001 ("" mientras es borrador)
  fecha: string;
  clienteId: string;
  cliente: string;
  clienteDoc: string;
  clienteDireccion: string;
  npId?: string;
  npNumero?: string;
  /** Servicio técnico (Arequipa, 2026-12-29): repuestos facturados de un servicio ya entregado. Sus repuestos ya salieron del stock al entregar. */
  servicioTecnicoId?: string;
  servicioTecnicoNumero?: string;
  /** Secocha (Williams 2026-12-08): una factura de varias notas de pedido / cotizaciones. Incluye npId (la primera). */
  npIds?: string[];
  items: LineaVenta[];
  conIgv: boolean;
  /** Precios de las líneas con IGV incluido (Williams 2026-11-14). Los anteriores no lo tienen: precios sin IGV. */
  preciosConIgv?: boolean;
  descuento: number;
  base: number;
  igv: number;
  total: number;
  formaPago: FormaPagoVenta;
  condPagoId: string;
  condPagoNombre: string;
  diasCredito: number;
  fechaVenc: string;
  inicial: number;
  cuotas: Cuota[];
  saldo: number; // por cobrar
  estado: "BORRADOR" | "EMITIDO" | "ANULADO";
  /** Estado en SUNAT (la fuente de verdad es la tabla sunat_cpe; aquí queda una copia para PDF y filtros). */
  estadoSunat: EstadoSunat;
  /** Datos de la respuesta de SUNAT: hash de la firma (representación impresa / QR) y CDR. */
  sunat?: {
    hash: string;
    codigo: string;
    descripcion: string;
    entorno: "beta" | "produccion";
    fecha: string;
    /** Emitido vía Nubefact (emitir-comprobante): número con el que se registró y enlaces del PSE. */
    numero?: string;
    enlacePdf?: string;
    enlaceXml?: string;
    enlaceCdr?: string;
  };
  /** Notas de crédito / débito: comprobante que modifican y motivo (catálogos SUNAT 09 / 10). */
  ref?: { id: string; tipo: "FACTURA" | "BOLETA"; numero: string; fecha: string };
  motivoCodigo?: string;
  motivoDescripcion?: string;
  lugarEntrega: string;
  odId?: string;
  odNumero?: string;
  asientoId?: string;
  vendedor: string;
  comprobanteExterno?: ComprobanteExterno;
  /** Secocha: constancia de no adeudo emitida al completar el pago (Williams 2026-12-08). */
  constanciaNoAdeudo?: ConstanciaNoAdeudo;
  historial: EventoHistorial[];
}

/** Constancia de no adeudo (Secocha): número CNA-<documento>, fecha de cancelación y quién registró el último cobro. */
export interface ConstanciaNoAdeudo {
  numero: string;
  fecha: string;
  usuario: string;
}

export interface CobroVenta {
  id: string;
  /** "" cuando el cobro es de una nota de pedido (npId). */
  comprobanteId: string;
  comprobanteNumero: string;
  npId?: string;
  npNumero?: string;
  cliente: string;
  fecha: string;
  monto: number;
  medio: "CAJA" | "BANCO";
  cuenta: string; // Caja General · Interbank Soles / Caja Chica (efectivo) / Fondo de Reserva (efectivo); antiguos: Caja principal, BCP…
  referencia: string; // N° operación
  /** Voucher / constancia bancaria (obligatorio desde S/ 2,000 o US$ 500). */
  adjunto?: AdjuntoOperacion;
  /** Observación libre del cobro (opcional). */
  observacion?: string;
  /** Última corrección hecha por SOPORTE (editar cobro con PIN). */
  editadoPor?: string;
  editadoEn?: string;
  usuario: string;
  created_at: string;
}

export interface AsientoContable {
  id: string;
  fecha: string;
  glosa: string;
  comprobanteId: string;
  lineas: { cuenta: string; nombre: string; debe: number; haber: number }[];
}

/**
 * Estados de Almacén: PENDIENTE → PEDIDO_ALISTADO → PEDIDO_ENTREGADO / DEJADO_EN_AGENCIA.
 * (EN_PREPARACION, DESPACHADO_PARCIAL y DESPACHADO_TOTAL son de órdenes antiguas; ver estadoOD() en lib/ventas.ts.)
 */
export type EstadoOD =
  | "PENDIENTE"
  | "PEDIDO_ALISTADO"
  | "PEDIDO_ENTREGADO"
  | "DEJADO_EN_AGENCIA"
  | "ANULADO"
  | "EN_PREPARACION"
  | "DESPACHADO_PARCIAL"
  | "DESPACHADO_TOTAL";

export type LugarEntrega =
  | "OFICINA_AREQUIPA"
  | "SECOCHA"
  | "ENVIO_AGENCIA"
  | "LOCAL_COMERCIAL_CLIENTE"
  | "OFICINA_CLIENTE"
  | "ENTREGA_ENCARGADO";

/** Datos de despacho que Ventas llena antes de emitir (obligatorios). */
export interface DatosDespacho {
  lugar: LugarEntrega | "";
  agenciaNombre: string; // Shalom, Marvisur…
  guiaNro: string;
  costoEnvio: number;
  direccionDestino: string;
  /** LOCAL_COMERCIAL_CLIENTE / OFICINA_CLIENTE: dirección del cliente (obligatoria). */
  clienteDireccion?: string;
  /** ENTREGA_ENCARGADO: quien recoge (nombre y DNI obligatorios). */
  encargadoNombre?: string;
  encargadoDni?: string;
  encargadoTelefono?: string;
}

export interface ArchivoAdjunto {
  nombre: string;
  tipo: string;
  url: string; // dataURL
}

export interface LineaDespacho {
  id: string;
  productoNombre: string; // nombre en Almacén (vacío = servicio, no mueve stock)
  descripcion: string;
  unidad: string;
  ancho: number;
  alto: number;
  cantidadPiezas: number;
  solicitado: number; // en la unidad de stock (m² si unidad M2)
  despachado: number;
  /** Código del producto en Almacén (id del stock) y ubicación (sedes con stock) al emitir. */
  codigo?: string;
  ubicacion?: string;
  /** Equipo terminado (fabricado): se despacha por chasis, no por stock de repuestos. */
  codigo_chasis?: string;
}

export interface MovimientoDespacho {
  fecha: string;
  responsable: string;
  sede: string;
  guiaRemision: string;
  observacion: string;
  foto?: { nombre: string; tipo: string; url: string };
  lineas: { lineaId: string; cantidad: number }[];
}

export interface OrdenDespacho {
  id: string;
  numero: string; // OD-0001
  fecha: string;
  comprobanteId: string;
  comprobanteNumero: string;
  clienteId: string;
  cliente: string;
  lugarEntrega: string;
  items: LineaDespacho[];
  estado: EstadoOD;
  despachos: MovimientoDespacho[];
  historial: EventoHistorial[];
  // --- Flujo Ventas -> Almacén
  /** Nota de pedido que originó la OD (al aprobarla). comprobanteId/Numero quedan vacíos hasta facturar. */
  npId?: string;
  npNumero?: string;
  clienteDoc?: string;
  vendedor?: string;
  lugar?: LugarEntrega;
  agenciaNombre?: string;
  guiaNro?: string;
  costoEnvio?: number;
  direccionDestino?: string;
  clienteDireccionEntrega?: string;
  encargadoNombre?: string;
  encargadoDni?: string;
  encargadoTelefono?: string;
  observacion?: string;
  creadoPor?: string; // Ventas
  atendidoPor?: string; // Almacén
  /** Firma del cliente (Marcar entregado) y foto de la guía (Dejado en agencia). */
  firmaCliente?: ArchivoAdjunto;
  recibidoPor?: string;
  fotoGuia?: ArchivoAdjunto;
  /** false hasta que Almacén abre la pestaña: campana "nueva orden". */
  vistoAlmacen?: boolean;
  /** OD de una NP de Secocha: se atiende con OT + guía de remisión (traslado a Secocha). */
  origenSecocha?: OrigenSecocha;
  trasladoId?: string;
  trasladoCodigo?: string;
  postVentaStatus?: string | null; // reservado
  actualizado?: string;
}

/** Cotización de Secocha (2026-12-08): lista propia, COT-SEC-0001. Pasa a nota de pedido o se factura; una NP nunca vuelve a cotización. */
/** Secocha (Williams 2026-12-08): orden de mantenimiento, reparación o garantía de fábrica (OM-SEC-0001). */
export type TipoMantenimiento = "MANTENIMIENTO" | "REPARACION" | "GARANTIA";
export type LugarMantenimiento = "TALLER" | "LABOR_MINERA";
/** ABIERTA (en trabajo) → TERMINADA (reporte del mecánico listo) → CERRADA (cobro generado o garantía sin cobro) · ANULADA. */
export type EstadoMantenimiento = "ABIERTA" | "TERMINADA" | "CERRADA" | "ANULADA";

export interface OrdenMantenimiento {
  id: string;
  numero: string; // OM-SEC-0001
  /** Fecha del servicio. */
  fecha: string;
  tipo: TipoMantenimiento;
  lugar: LugarMantenimiento;
  /** Taller / nombre de la labor minera, nivel, tajo, etc. */
  ubicacion: string;
  clienteId: string;
  cliente: string; // empresa a quien se realizó el servicio
  clienteDoc: string;
  /** Representante del cliente: nombre y número de contacto. */
  contactoNombre: string;
  contactoTelefono: string;
  /** Equipo atendido: descripción, marca/modelo, N° de serie, horómetro. */
  equipo: string;
  equipoSerie: string;
  horometro: string;
  /** Repuestos usados (del stock de Secocha o libres) con su precio (con IGV). */
  repuestos: LineaVenta[];
  /** Tiempo de trabajo. */
  horaInicio: string;
  horaFin: string;
  horas: number;
  /** Mano de obra por hora (con IGV). 0 en garantía. */
  tarifaHora: number;
  /** Mecánico(s) que realizaron el servicio. */
  mecanicos: string;
  /** Quién autorizó el servicio (cliente o Secocha). */
  autorizadoPor: string;
  /** Reporte del mecánico. */
  falla: string;
  trabajoRealizado: string;
  recomendaciones: string;
  observaciones: string;
  estado: EstadoMantenimiento;
  /** Nota de pedido generada para el cobro (cuentas por cobrar y comprobante electrónico). */
  npId?: string;
  npNumero?: string;
  /** Garantía cerrada: los repuestos salieron del stock sin cobro. */
  stockDescontado?: boolean;
  motivoAnulacion?: string;
  creadoPor: string;
  historial: EventoHistorial[];
}

export interface CotizacionVenta extends Omit<NotaPedido, "estado" | "comprobanteId" | "odId" | "odNumero" | "npId"> {
  estado: "VIGENTE" | "CONVERTIDA" | "ANULADA";
  /** Nota de pedido creada desde esta cotización. */
  npId?: string;
  motivoAnulacion?: string;
}
