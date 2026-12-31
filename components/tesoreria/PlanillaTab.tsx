"use client";

import { pdfBoletaPago, type ConceptoBoleta } from "@/lib/pdf";
import { ListaDocs, type FilaDoc } from "@/components/ui/ListaDocs";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Archive, Building2, Calculator, CalendarDays, ClipboardList, Copy, Eye, FileDown, HandCoins, Lock, Pencil, Plus, Trash2, Upload, Users } from "lucide-react";
import { Badge, Button, Card, CardHeader, Empty, Input, Modal, Tabs, Td, Table, cn, ejecutar, ejecutarAsync, toast } from "@/components/ui";
import {
  AFP_OPTIONS,
  KEYS,
  MSG_ASISTENCIA_BLOQUEADA,
  TIPOS_SUELDO,
  detectarDuplicados,
  divisorSueldo,
  DIAS_PERIODO_MENSUAL,
  esContratista,
  eliminarTrabajador,
  fechaLocal,
  fechaPE,
  frecuenciaPagoDe,
  getAliasHuellas,
  hoy,
  idAsistencia,
  importarAsistenciaReloj,
  normalizarPeriodo,
  codigoBoleta,
  r2,
  registrarDesdeAsistencia,
  soles,
  sumarDias,
  trabajadorVacio,
  unirDuplicado,
  useStore,
  vincularHuella,
  desvincularHuella,
  getTrabajadores,
  useTrabajadores,
} from "@/lib/storage";
import { esSoporte, getSesion } from "@/lib/auth";
import { puedeEditarModulo, rolesDe } from "@/lib/permisos";
import { HORA_TARDANZA, aplicarAlias, horasReales, leerMarcaciones, resumirAsistencia, textoCsv, type AsistenciaMap } from "@/lib/asistencia";
import { MODOS_LIQUIDACION, cambiarConfig, cambiarModo, liquidacionDe, liquidar, liquidarPorHora, type ResultadoLiquidacion } from "@/lib/liquidacion";
import { CerrarSemana } from "@/components/planilla/CerrarSemana";
import { AdelantosTrabajador } from "@/components/planilla/AdelantosTrabajador";
import { PagarSemanaFiltrada } from "@/components/planilla/PagarSemanaFiltrada";
import { EditarListaSemana } from "@/components/planilla/EditarListaSemana";
import { enLista, listaDe, type ListaSemana } from "@/lib/listaSemana";
import { esPeriodoMensual, periodoDeFecha, periodoMensualDeFecha, rangoPeriodo, rangoPeriodoMensual } from "@/lib/periodo";
import { AsistenciaDias } from "@/components/planilla/AsistenciaDias";
import { emparejar, sinHuellas, type DetalleHuella, type NoEncontrado } from "@/lib/emparejarReloj";
import { ResultadoImportacion } from "@/components/planilla/ResultadoImportacion";
import { Contratistas } from "@/components/planilla/Contratistas";
import QuickActions, { QA_IDS } from "@/components/tesoreria/QuickActions";
import { ContratistasMaestro } from "@/components/planilla/ContratistasMaestro";
import { FichaTrabajador } from "@/components/planilla/FichaTrabajador";
import { PersonalTabla } from "@/components/planilla/PersonalTabla";
import { HistorialPlanilla } from "@/components/planilla/HistorialPlanilla";
import { LiquidacionCelda } from "@/components/planilla/LiquidacionCelda";
import { useHistorialPlanilla } from "@/components/planilla/useHistorialPlanilla";
import { useAdelantosPendientes } from "@/components/planilla/useAdelantosPendientes";
import { adelantosADescontar, pendientesDe, type Adelanto, type PendientesTrabajador } from "@/lib/adelantos";
import { conceptosDe, etiquetaTipo, type Concepto } from "@/lib/conceptos";
import { useConceptosPendientes } from "@/components/planilla/useConceptosPendientes";
import { ConceptosTrabajador } from "@/components/planilla/ConceptosTrabajador";
import { PagarAguinaldo } from "@/components/planilla/PagarAguinaldo";
import { detalleDeCierres, trabajadoresPagadosPeriodo, type FilaCierre, type HistorialDetalle, type HistorialPlanilla as CabeceraHistorial } from "@/lib/historial";
import { boletaHistorial } from "@/components/planilla/DetalleHistorial";
import type { AsistenciaPeriodo, DiaJustificado, LiquidacionPeriodo, ModoLiquidacion, TipoAfp, TipoSueldo, Trabajador } from "@/lib/types";

type Tab = "trabajadores" | "personal" | "planilla" | "historial" | "contratistas";

type TrabajadorCalc = Trabajador & {
  reloj: { dias: number; horas: number; tardanzas: number }; // asistencia del reloj (bloqueada)
  tieneAsistencia: boolean; // tiene_asistencia_semana: horas (o días) > 0 en el reloj del periodo (o días justificados)
  fechasReloj: Map<string, string[]> | null; // marcas por día (Excel de esta sesión o detalle guardado); null = import antiguo
  justificadosLista: DiaJustificado[]; // días justificados con contraseña (no marcados en el reloj)
  justificados: number; // cuántos: se pagan como días asistidos
  sinHorasReloj: boolean; // S/ por hora: el periodo guardado no tiene horas (edición manual o import antiguo)
  liq: ResultadoLiquidacion; // días / horas a pagar y montos
  dias: number;
  horas: number;
  tardanzas: number;
  origen?: AsistenciaPeriodo["origen_edicion"] | "MANUAL";
  valorHora: number;
  bruto: number;
  descuentoAfp: number;
  neto: number;
  adelantosPendientes: number; // todos los adelantos PENDIENTES del trabajador
  adelantosDescuento: number; // los que se descuentan en este pago (caben en el neto)
  adelantoIds: string[];
  adelantosDetalle: Adelanto[]; // los descontados, uno por fila en la boleta
  conceptosMonto: number; // bonos y viáticos PENDIENTES del periodo (se suman al neto)
  conceptoIds: string[];
  conceptosDetalle: Concepto[];
  totalPagar: number; // neto + conceptos - adelantosDescuento
  periodoFila: string; // periodo al que pertenece la fila (semanal o mensual): cada una se paga y cierra en el suyo
};

/** Excel importado en esta sesión: se muestra completo, sin filtrar por periodo ni por fechas. */
type ExcelImportado = { asistencia: AsistenciaMap; desde: string; hasta: string };

// Datos antiguos pueden traer un tipo de sueldo / pensión que ya no existe: no romper la pantalla.
const sueldoDe = (t: Trabajador) => TIPOS_SUELDO[t.tipoSueldo as TipoSueldo] ?? TIPOS_SUELDO.DIARIO;
const afpLabel = (t: Trabajador): string => AFP_OPTIONS[t.afpTipo as TipoAfp]?.label ?? String(t.afpTipo ?? "-");
const horasTxt = (h: number) => h.toLocaleString("es-PE", { maximumFractionDigits: 2 });
const valorHoraTxt = (v: number) => `S/ ${v.toFixed(4)}`;

/** Filtro por tipo de sueldo de la planilla del periodo. */
type FiltroSueldo = "TODOS" | "DIARIO" | "MENSUAL" | "POR_HORA";
const FILTROS_SUELDO: { id: FiltroSueldo; label: string; grupo: string }[] = [
  { id: "TODOS", label: "Todos", grupo: "TODOS" },
  { id: "DIARIO", label: "S/ Diario", grupo: "DIARIO" },
  { id: "MENSUAL", label: "S/ Mensual", grupo: "MENSUAL" },
  { id: "POR_HORA", label: "S/ por Hora", grupo: "POR HORA" },
];
/** Diario: sueldo por día · Por hora: sueldo por hora · Mensual: sueldo fijo del periodo (mensual, quincenal o semanal). */
const filtroDe = (t: Trabajador): Exclude<FiltroSueldo, "TODOS"> =>
  t.tipoSueldo === "POR_HORA" ? "POR_HORA" : t.tipoSueldo === "MENSUAL" || t.tipoSueldo === "QUINCENAL" || t.tipoSueldo === "SEMANAL" ? "MENSUAL" : "DIARIO";
const grupoDe = (f: FiltroSueldo) => FILTROS_SUELDO.find((x) => x.id === f)!.grupo;
/** Régimen de pago (Williams 2026-11-30): PLANILLA = con AFP/ONP (mayormente mensual); RH = recibo por honorarios,
 *  sin AFP/ONP (mayormente semanal). Cada régimen tiene su propio pago y cierre. */
type Regimen = "PLANILLA" | "RH";
const regimenDe = (t: Pick<Trabajador, "afpTipo">): Regimen => (t.afpTipo === "SIN" ? "RH" : "PLANILLA");
/** Prefijo de la clave de pago en el historial: la planilla queda igual; RH agrega "RH · " para no mezclarse. */
const prefijoRegimen = (r: Regimen) => (r === "RH" ? "RH · " : "");

const MESES_TXT = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
/** Lunes a domingo de la semana actual. */
function semanaActual(): { desde: string; hasta: string } {
  const dia = (new Date().getDay() + 6) % 7; // lunes = 0
  const desde = sumarDias(hoy(), -dia);
  return { desde, hasta: sumarDias(desde, 6) };
}
/** "Semana 14 - 01 al 07 Abril 2026" (si cruza de mes: "30 Marzo al 05 Abril 2026"). */
function etiquetaSemana(periodo: string, desde: string, hasta: string): string {
  const mes = rangoPeriodoMensual(periodo);
  if (mes) {
    const [y, m] = mes.desde.split("-");
    return `Pago mensual - ${MESES_TXT[Number(m) - 1]} ${y} (01 al ${mes.hasta.slice(8)})`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) return normalizarPeriodo(periodo);
  const n = periodo.match(/SEMANA\s+(\d+)/i)?.[1];
  const [y1, m1, d1] = desde.split("-");
  const [y2, m2, d2] = hasta.split("-");
  const ini = m1 === m2 && y1 === y2 ? d1 : `${d1} ${MESES_TXT[Number(m1) - 1]}${y1 !== y2 ? ` ${y1}` : ""}`;
  return `${n ? `Semana ${n} - ` : ""}${ini} al ${d2} ${MESES_TXT[Number(m2) - 1]} ${y2}`;
}

/** Fila del historial (copia de la planilla tal como se ve) para pagar / cerrar. */
const filaCierre = (t: TrabajadorCalc): FilaCierre => ({
  trabajador_id: t.id,
  nombre: t.nombre,
  dni: t.dni || null,
  cargo: t.cargo || null,
  fecha_ingreso: t.fechaIngreso || null,
  tipo_sueldo: sueldoDe(t).label,
  pension: afpLabel(t),
  afp_porcentaje: t.afpPorcentaje || 0,
  sueldo: t.sueldo,
  dias: t.dias,
  horas: t.horas,
  tardanzas: t.tardanzas,
  valor_hora: Math.round(t.valorHora * 10000) / 10000,
  bruto: t.bruto,
  descuento_afp: t.descuentoAfp,
  neto: t.neto,
  adelantos: t.adelantosDescuento,
  total_pagar: t.totalPagar,
  adelanto_ids: t.adelantoIds,
  conceptos: t.conceptosMonto,
  concepto_ids: t.conceptoIds,
  origen: t.origen ?? null,
});

/** Antigüedad legible desde la fecha de ingreso. */
function antiguedad(fechaIngreso: string): string {
  if (!fechaIngreso) return "-";
  const [y, m, d] = fechaIngreso.split("-").map(Number);
  const [hy, hm, hd] = hoy().split("-").map(Number);
  let meses = (hy - y) * 12 + (hm - m) - (hd < d ? 1 : 0);
  if (meses < 0) meses = 0;
  const a = Math.floor(meses / 12);
  const r = meses % 12;
  if (a === 0) return r === 0 ? "< 1 mes" : `${r} mes${r > 1 ? "es" : ""}`;
  return `${a} año${a > 1 ? "s" : ""}${r ? ` ${r} m` : ""}`;
}

/**
 * Asistencia del reloj (Excel importado en esta sesión o lo guardado en Supabase para el periodo)
 * + liquidación del periodo (modo DÍAS / HORAS / DÍAS + HORAS y ajustes manuales).
 */
/** Días de lunes a sábado en un rango (el domingo no es día laborable). */
function diasLaborables(desde: string, hasta: string): number {
  const [y1, m1, d1] = desde.split("-").map(Number);
  const [y2, m2, d2] = hasta.split("-").map(Number);
  const fin = Date.UTC(y2, m2 - 1, d2);
  let n = 0;
  for (let t = Date.UTC(y1, m1 - 1, d1); t <= fin; t += 86400000) if (new Date(t).getUTCDay() !== 0) n++;
  return n;
}

function calcular(t: Trabajador, liq: LiquidacionPeriodo, asistenciaExterna?: AsistenciaMap | null, registro?: AsistenciaPeriodo, laborables = 0): TrabajadorCalc {
  const fechas = asistenciaExterna?.get(t.id);
  const porHora = t.tipoSueldo === "POR_HORA";
  // Marcas por día: las del Excel de esta sesión o el detalle guardado al importar
  const fechasReloj = fechas ?? (registro?.detalle ? new Map(Object.entries(registro.detalle)) : null);
  // Días JUSTIFICADOS (Ver días › Editar con contraseña): cuentan como día asistido, salvo que el reloj ya marque ese día
  const justificadosLista = (registro?.justificados ?? []).filter((j) => !(fechasReloj?.get(j.fecha)?.length));
  const nJust = justificadosLista.length;
  // S/ por hora: horas REALES del reloj (marcas), nunca días × jornada
  const reloj = fechas
    ? { ...resumirAsistencia(fechas), ...(porHora ? { horas: horasReales(fechas) } : {}) }
    : { dias: registro?.dias ?? 0, horas: registro?.horas ?? (porHora ? 0 : (registro?.dias ?? 0) * liq.horasJornada), tardanzas: registro?.tardanzas ?? 0 };
  // S/ por hora (cualquier modo): básico = S/ hora × horas reales del reloj (sin jornada); extra solo manual
  // Se paga según el TIPO DE SUELDO (Williams 2026-11-19): por hora solo el sueldo "Por hora"; diario / semanal /
  // quincenal / mensual siempre por DÍAS aunque el periodo esté en modo HORAS (antes: 54 h × S/ 7.75 en vez de 6 días × S/ 62).
  const cfg = liq.modo === "HORAS" ? { ...liq, modo: "DIAS" as const } : liq;
  // Cada día justificado = 1 día asistido (S/ por hora: una jornada de horas por día)
  const jornada = liq.horasJornada > 0 ? liq.horasJornada : 8;
  const aPagar = { dias: reloj.dias + nJust, horas: reloj.horas + nJust * jornada };
  // Sueldo MENSUAL con asistencia completa (asistidos + justificados cubren todos los días laborables del mes):
  // se paga el sueldo de la ficha. Si falta algún día sin justificar, se calcula por días trabajados (Williams 2026-11-30).
  const completo = t.tipoSueldo === "MENSUAL" && laborables > 0 && aPagar.dias >= laborables && !liq.ajustes[t.id];
  const aPagarMes = completo ? { dias: DIAS_PERIODO_MENSUAL, horas: aPagar.horas } : aPagar;
  const r = porHora ? liquidarPorHora(t.sueldo, aPagar.horas, liq.ajustes[t.id]) : liquidar(t.sueldo, divisorSueldo(t), aPagarMes, cfg, liq.ajustes[t.id]);
  // AFP / ONP: % sobre lo que se paga por los días (u horas) laborados, nunca sobre el sueldo completo del mes
  const descuentoAfp = r2(r.bruto * ((t.afpPorcentaje || 0) / 100));
  const neto = r2(r.bruto - descuentoAfp);
  return {
    ...t,
    reloj,
    tieneAsistencia: reloj.horas > 0 || reloj.dias > 0 || nJust > 0,
    fechasReloj,
    justificadosLista,
    justificados: nJust,
    sinHorasReloj: porHora && !fechas && !!registro && (registro.horas === null || registro.horas === undefined),
    liq: r,
    dias: r.dias,
    horas: r.horas,
    tardanzas: reloj.tardanzas,
    valorHora: r.sueldoHora,
    bruto: r.bruto,
    descuentoAfp,
    neto,
    origen: r.manual ? "MANUAL" : fechas ? "RELOJ" : registro?.origen_edicion,
    adelantosPendientes: 0,
    adelantosDescuento: 0,
    adelantoIds: [],
    adelantosDetalle: [],
    conceptosMonto: 0,
    conceptoIds: [],
    conceptosDetalle: [],
    totalPagar: neto,
    periodoFila: "",
  };
}

/**
 * Sueldo - adelantos = total a pagar. Se descuentan los adelantos PENDIENTES del más antiguo al más reciente
 * mientras quepan en el neto; el que no alcanza queda pendiente para la siguiente planilla.
 */
function conAdelantos(c: TrabajadorCalc, grupos: Map<string, PendientesTrabajador>, conceptosPeriodo: Concepto[]): TrabajadorCalc {
  // Bonos y viáticos PENDIENTES del periodo: se suman al neto antes de descontar adelantos
  // El aguinaldo NO entra al sueldo del periodo: se paga aparte (PagarAguinaldo)
  const conceptos = conceptosPeriodo
    .filter((x) => x.trabajador_id === c.id && x.estado === "PENDIENTE" && x.tipo !== "AGUINALDO")
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const conceptosMonto = r2(conceptos.reduce((s, x) => s + x.monto, 0));
  const aPagar = r2(c.neto + conceptosMonto);
  const pendientes = pendientesDe(c, grupos);
  const { descontar, total } = pendientes.length ? adelantosADescontar(pendientes, aPagar) : { descontar: [] as Adelanto[], total: 0 };
  return {
    ...c,
    conceptosMonto,
    conceptoIds: conceptos.map((x) => x.id),
    conceptosDetalle: conceptos,
    adelantosPendientes: r2(pendientes.reduce((s, a) => s + a.monto, 0)),
    adelantosDescuento: total,
    adelantoIds: descontar.map((a) => a.id),
    adelantosDetalle: descontar,
    totalPagar: Math.max(0, r2(aPagar - total)), // nunca negativo
  };
}

/** Trabajador ya pagado en esta planilla: montos del cierre guardado (la pantalla ya no ve los bonos y adelantos pagados). */
function conPagoGuardado(c: TrabajadorCalc, pago?: { fila: HistorialDetalle; historial: CabeceraHistorial }): TrabajadorCalc {
  if (!pago) return c;
  const f = pago.fila;
  const conceptosMonto = f.conceptos ?? r2(f.total_pagar - f.neto + f.adelantos);
  return { ...c, conceptosMonto, adelantosDescuento: f.adelantos, totalPagar: f.total_pagar };
}

/** Tooltip de la columna ADELANTOS: "10/09/2026 - Efectivo - Pasaje: S/ 500.00" por línea y el total. */
function detalleAdelantosTxt(lista: Adelanto[]): string {
  const lineas = lista.map((a) => `${[fechaPE(a.fecha), a.medio_pago, a.motivo || "Sin motivo"].filter(Boolean).join(" - ")}: ${soles(a.monto)}`);
  return [...lineas, `Total: ${soles(r2(lista.reduce((s, a) => s + a.monto, 0)))}`, "Clic para ver el desglose"].join("\n");
}

/** Lo del reloj: solo lectura (se cambia con Importar asistencia o el Módulo Creador). */
function CampoBloqueado({ valor, alerta }: { valor: number | string; alerta?: boolean }) {
  return (
    <span className={cn("readonly-field", alerta && "text-orange-600")} title={MSG_ASISTENCIA_BLOQUEADA} aria-readonly="true" contentEditable={false}>
      <Lock size={11} aria-hidden="true" />
      {valor}
    </span>
  );
}

/** Planilla (antes /dashboard/planilla): ahora es la pestaña Planilla de Tesorería / Compras. Usa las mismas tablas. */
export default function PlanillaTab() {
  const maestro = useTrabajadores();
  // Contratistas: mismo maestro, pero fuera de la lista de operarios y de la planilla del periodo
  const trabajadores = useMemo(() => maestro.filter((t) => !esContratista(t)), [maestro]);
  const nContratistas = maestro.length - trabajadores.length;
  const sesion = getSesion();
  const soloLectura = !!sesion?.soloLectura; // Gerencia: ver sin editar
  const puedeEditar = puedeEditarModulo(sesion, "finanzas");
  // Tabla de personal: solo Planilla y SOPORTE (RBAC)
  const verPersonal = esSoporte(sesion) || rolesDe(sesion).includes("planilla");
  const [tab, setTab] = useState<Tab>("trabajadores");

  const historial = useHistorialPlanilla();
  const adelantos = useAdelantosPendientes();
  const conceptos = useConceptosPendientes();

  // /dashboard/compras?tab=planilla&sub=historial (vuelta desde el detalle de un periodo cerrado)
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("sub");
    if (t === "historial" || t === "contratistas" || t === "planilla") setTab(t);
    else if (t === "personal" && verPersonal) setTab("personal"); // Finanzas › Planilla › Personal
  }, []);
  const asistencia = useStore<AsistenciaPeriodo[]>(KEYS.ASISTENCIA, []);
  const liquidaciones = useStore<LiquidacionPeriodo[]>(KEYS.LIQUIDACIONES, []);
  useStore(KEYS.HUELLAS_ALIAS, {}); // mantiene el alias de huellas al día (Realtime)
  // Vacío al entrar: se completa solo al importar el reloj (SEMANA 41 - OCTUBRE 2026); si el usuario lo escribe, se respeta
  const [periodo, setPeriodoEstado] = useState("");
  const [periodoManual, setPeriodoManual] = useState(false);
  const setPeriodo = (v: string) => {
    setPeriodoEstado(v);
    setPeriodoManual(v.trim() !== "");
    setJuntos(null); // elegir un periodo a mano vuelve a la planilla de ese periodo
  };
  const sinPeriodo = !normalizarPeriodo(periodo);
  const [importando, setImportando] = useState(false);
  const [excel, setExcel] = useState<ExcelImportado | null>(null);
  const [boletaSel, setBoletaSel] = useState<TrabajadorCalc | null>(null);
  const [ficha, setFicha] = useState<{ form: Trabajador; idOriginal?: string } | null>(null);
  const [verInactivos, setVerInactivos] = useState(false);
  const [filtro, setFiltro] = useState<FiltroSueldo>("DIARIO");
  const [rango, setRango] = useState(semanaActual);
  const [adelantoDe, setAdelantoDe] = useState<TrabajadorCalc | null>(null);
  const [conceptoDe, setConceptoDe] = useState<TrabajadorCalc | null>(null);
  const [diasDe, setDiasDe] = useState<string | null>(null); // "Ver días" de la asistencia importada (N° trabajador)
  const [soloAsistencia, setSoloAsistencia] = useState(true);
  const [regimen, setRegimen] = useState<Regimen>("PLANILLA");
  const [editarLista, setEditarLista] = useState(false);
  // Reloj con dos tipos de pago: MENSUAL va a su planilla del mes y el resto a la del periodo elegido
  const [avisoMixto, setAvisoMixto] = useState<{ semana: string; mes: string; nSemana: number; nMes: number } | null>(null);
  // Tras importar el reloj: todos los periodos del Excel (la semana y cada mes) en UNA sola tabla de pagos
  const [juntos, setJuntos] = useState<string[] | null>(null);
  // Huellas del reloj sin trabajador seguro (se vinculan a mano) y el último Excel, para reprocesarlo al vincular
  const [noEncontrados, setNoEncontrados] = useState<NoEncontrado[]>([]);
  const [ultimasFilas, setUltimasFilas] = useState<Record<string, unknown>[] | null>(null);
  const [eleccion, setEleccion] = useState<Record<string, string>>({});
  const [detalleImport, setDetalleImport] = useState<DetalleHuella[]>([]);
  const listas = useStore<ListaSemana[]>(KEYS.LISTAS_SEMANA, []);

  const liq = useMemo(() => liquidacionDe(liquidaciones, periodo), [liquidaciones, periodo]);
  const incompletos = trabajadores.filter((t) => t.activo && !t.fechaIngreso);
  const duplicados = useMemo(() => detectarDuplicados(maestro), [maestro]);
  // Asistencia guardada en Supabase para el periodo elegido
  const delPeriodo = useMemo(() => {
    const m = new Map<string, AsistenciaPeriodo>();
    asistencia.filter((a) => a.periodo === normalizarPeriodo(periodo)).forEach((a) => m.set(a.id, a));
    return m;
  }, [asistencia, periodo]);
  // Planilla del mes ("MENSUAL - OCTUBRE 2026"): solo fichas con pago mensual; la de la semana: solo las de pago semanal
  const mensualPeriodo = esPeriodoMensual(periodo);
  const delTipoPeriodo = (t: Trabajador) => (frecuenciaPagoDe(t) === "MENSUAL") === mensualPeriodo;
  // Periodos que se muestran: el elegido, o (tras importar) todos los del Excel en una sola tabla
  const periodosVista = useMemo(() => (juntos?.length ? juntos : [periodo]), [juntos, periodo]);
  const periodosKey = periodosVista.map((p) => normalizarPeriodo(p)).join("|");
  // Cierres guardados de estos periodos y lo que se pagó a cada trabajador (para que la boleta y la lista muestren lo real)
  const baseDe = (p: string) => (regimen === "RH" ? `${normalizarPeriodo(p)} · RH` : normalizarPeriodo(p));
  const [pagosPeriodo, setPagosPeriodo] = useState<Map<string, { fila: HistorialDetalle; historial: CabeceraHistorial }>>(new Map());
  useEffect(() => {
    let vivo = true;
    const cierres = historial.lista.filter((h) => periodosKey.split("|").some((p) => h.periodo === baseDe(p) || h.periodo.startsWith(`${baseDe(p)} · `)));
    detalleDeCierres(cierres.map((h) => h.id))
      .then((filas) => {
        if (!vivo) return;
        const m = new Map<string, { fila: HistorialDetalle; historial: CabeceraHistorial }>();
        filas.forEach((fila) => {
          const historial = cierres.find((h) => h.id === fila.historial_id);
          if (historial && !m.has(fila.trabajador_id)) m.set(fila.trabajador_id, { fila, historial });
        });
        setPagosPeriodo(m);
      })
      .catch(() => vivo && setPagosPeriodo(new Map()));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historial.lista, periodosKey, regimen]);
  // Filas de UN periodo (semanal o mensual): solo los de ese tipo de pago, con su liquidación, asistencia y bonos
  const filasDelPeriodo = (p: string): TrabajadorCalc[] => {
    const pn = normalizarPeriodo(p);
    const mens = esPeriodoMensual(p);
    const liqP = liquidacionDe(liquidaciones, p);
    const rng = mens ? rangoPeriodoMensual(p) : null;
    // Excel de esta sesión: en el periodo mensual solo cuentan las marcas de ese mes
    let excelP: AsistenciaMap | null = excel?.asistencia ?? null;
    if (excelP && rng) {
      const m: AsistenciaMap = new Map();
      excelP.forEach((fechas, id) => {
        const f = new Map([...fechas].filter(([fecha]) => fecha >= rng.desde && fecha <= rng.hasta));
        if (f.size) m.set(id, f);
      });
      excelP = m;
    }
    const laborables = rng ? diasLaborables(rng.desde, rng.hasta) : 0; // lunes a sábado: si el MENSUAL vino completo
    const delP = new Map<string, AsistenciaPeriodo>(asistencia.filter((a) => a.periodo === pn).map((a) => [a.id, a]));
    const conceptosP = conceptos.lista.filter((c) => c.periodo === pn);
    return trabajadores
      .filter((t) => t.activo && (frecuenciaPagoDe(t) === "MENSUAL") === mens && regimenDe(t) === regimen)
      .map((t) => ({
        ...conPagoGuardado(conAdelantos(calcular(t, liqP, excelP, delP.get(idAsistencia(p, t.id)), laborables), adelantos.grupos, conceptosP), pagosPeriodo.get(t.id)),
        periodoFila: pn,
      }));
  };
  const calculados = useMemo(
    () => periodosVista.flatMap((p) => filasDelPeriodo(p)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [periodosVista, trabajadores, liquidaciones, excel, asistencia, conceptos.lista, adelantos.grupos, regimen, pagosPeriodo]
  );
  // Ver días: todos los días de la ventana (periodo, Excel importado y marcas guardadas), también los sin marcas,
  // para poder justificar faltas. Sin esto, un periodo semanal solo mostraba su semana y los días sin marcas no salían.
  const ventanaDias = (t: TrabajadorCalc, excelVentana: { desde: string; hasta: string } | null) => {
    const fechasMarcadas = t.fechasReloj ? [...t.fechasReloj.keys()].sort() : [];
    const cand = [
      rangoPeriodo(t.periodoFila || normalizarPeriodo(periodo)),
      excelVentana,
      fechasMarcadas.length ? { desde: fechasMarcadas[0], hasta: fechasMarcadas[fechasMarcadas.length - 1] } : null,
    ].filter((x): x is { desde: string; hasta: string } => !!x && !!x.desde && !!x.hasta);
    if (!cand.length) return null;
    return { desde: cand.map((x) => x.desde).sort()[0], hasta: cand.map((x) => x.hasta).sort().slice(-1)[0] };
  };
  const liqDe = (p: string) => liquidacionDe(liquidaciones, p);
  const claveDe = (p: string) => {
    const b = baseDe(p);
    const existentesP = historial.lista.map((h) => h.periodo);
    return existentesP.includes(b) ? `${b} · PENDIENTES ${existentesP.filter((x) => x.startsWith(`${b} · PENDIENTES`)).length + 1}` : b;
  };
  // Trabajadores de la otra frecuencia (no entran a esta planilla): aviso con acceso a su periodo
  const otraFrecuencia = trabajadores.filter((t) => t.activo && !delTipoPeriodo(t));
  // Periodos con asistencia o ya pagados (sugerencias del campo Periodo), del más reciente al más antiguo
  const periodosConocidos = useMemo(() => {
    const num = (p: string) => {
      const m = /SEMANA\s+(\d+).*?(\d{4})/.exec(p);
      if (m) return Number(m[2]) * 100 + Number(m[1]);
      // MENSUAL - OCTUBRE 2026: justo después de la última semana del mes
      const r = rangoPeriodoMensual(p);
      return r ? Number(r.hasta.slice(0, 4)) * 100 + Math.ceil(Number(r.hasta.slice(5, 7)) * 4.35) + 0.5 : 0;
    };
    const set = new Set<string>([...asistencia.map((a) => a.periodo), ...historial.lista.map((h) => h.periodo.split(" · ")[0])].filter(Boolean));
    return [...set].sort((a, b) => num(b) - num(a) || b.localeCompare(a));
  }, [asistencia, historial.lista]);
  // Clave base del periodo: la planilla usa "PERIODO"; RH usa "PERIODO · RH" (no se bloquean entre sí)
  // Quién ya cobró: el estado es POR TRABAJADOR (cualquier cierre o pago guardado de sus periodos)
  const [pagadosIds, setPagadosIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    let vivo = true;
    Promise.all(periodosKey.split("|").map((p) => trabajadoresPagadosPeriodo(p)))
      .then((listas2) => vivo && setPagadosIds(new Set(listas2.flatMap((s) => [...s]))))
      .catch(() => vivo && setPagadosIds(new Set()));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodosKey, historial.lista]);
  const pagado = (t: Trabajador) => pagadosIds.has(t.id);
  // Lista de pago de cada periodo: con asistencia + agregados a mano - quitados (Editar lista manual)
  const incluido = (t: TrabajadorCalc) => enLista(t.id, t.tieneAsistencia, listaDe(listas, t.periodoFila || periodo));
  const listaPeriodo = listaDe(listas, periodo); // para el contador de "Editar lista manual" (periodo elegido)
  // Lo que se ve en la tabla: el tipo de sueldo filtrado y, con "Solo con asistencia", solo los de la lista
  const visibles = calculados.filter((t) => (filtro === "TODOS" || filtroDe(t) === filtro) && (!soloAsistencia || incluido(t)));
  const aPagar = visibles.filter(incluido);
  // Por cada periodo: "Pagar planilla" (cierra) y "Pagar semana filtrada" solo con sus propias filas
  const filasCierreDe = (pn: string) => calculados.filter((t) => t.periodoFila === pn && incluido(t) && !pagado(t)).map(filaCierre);
  const filasFiltradasDe = (pn: string) => aPagar.filter((t) => t.periodoFila === pn && !pagado(t)).map(filaCierre);
  const filtroActual = FILTROS_SUELDO.find((x) => x.id === filtro)!;
  const grupoPagoActual = prefijoRegimen(regimen) + filtroActual.grupo;
  const listaMaestro = trabajadores
    .filter((t) => verInactivos || t.activo)
    .sort((a, b) => Number(b.activo) - Number(a.activo) || a.id.localeCompare(b.id, undefined, { numeric: true }));
  // Totales solo de los filtrados que están en la lista de pago
  const totales = {
    basico: r2(aPagar.reduce((a, b) => a + b.liq.basico, 0)),
    extra: r2(aPagar.reduce((a, b) => a + b.liq.montoExtra, 0)),
    afp: r2(aPagar.reduce((a, b) => a + b.descuentoAfp, 0)),
    adelantos: r2(aPagar.reduce((a, b) => a + b.adelantosDescuento, 0)),
    conceptos: r2(aPagar.reduce((a, b) => a + b.conceptosMonto, 0)),
    pagar: r2(aPagar.reduce((a, b) => a + b.totalPagar, 0)),
  };

  // IMPORTAR ASISTENCIA — formato del reloj: N° | Nombre | Tiempo (DD/MM/YYYY HH:mm:ss) | Estado
  const importarAsistencia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = ""; // permite volver a importar el mismo archivo
    if (!file) return;
    setImportando(true);
    try {
      const XLSX = await import("xlsx");
      // raw: el CSV se lee como texto (sin convertir "05/10/2026" a mes/día); las celdas fecha de Excel llegan como número de serie.
      // El CSV se decodifica aparte para no leer "N°" como "NÂ°".
      const datos = await file.arrayBuffer();
      const wb = /\.(csv|txt)$/i.test(file.name)
        ? XLSX.read(textoCsv(datos), { type: "string", raw: true })
        : XLSX.read(datos, { type: "array", raw: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      await procesarAsistencia(XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "", raw: true }));
    } catch (err) {
      toast(err instanceof Error && err.name !== "SyntaxError" ? err.message : "No se pudo leer el archivo de asistencia.", "error");
    } finally {
      setImportando(false);
    }
  };

  /**
   * Importa las marcaciones: une cada huella con su trabajador (alias de huellas, alias por nombre, N° de huella,
   * o por nombre con 2+ palabras en común). Las dudosas no se importan: quedan en "no encontrados" para vincular.
   */
  const procesarAsistencia = async (filas: Record<string, unknown>[]) => {
    const leidas = leerMarcaciones(filas);
    const lista = getTrabajadores(); // al día (tras "Crear nuevo" / "Vincular")
    const emp = emparejar(leidas, lista, getAliasHuellas());
    // Agrupa por trabajador y por fecha; las huellas unidas (duplicados / por nombre) se suman al trabajador
    const { asistencia: mapa, nombres, desde, hasta } = aplicarAlias(sinHuellas(leidas, emp.noEncontrados.map((x) => x.huella)), emp.alias);
    setUltimasFilas(filas);
    setNoEncontrados(emp.noEncontrados);
    setEleccion(Object.fromEntries(emp.noEncontrados.map((x) => [x.huella, x.candidatos[0]?.id ?? ""])));
    setDetalleImport(emp.detalle);
    // Periodo: el que escribió el usuario; si no, la semana ISO de la primera fecha del reloj
    const per = periodoManual && normalizarPeriodo(periodo) ? normalizarPeriodo(periodo) : periodoDeFecha(desde || leidas.desde);
    if (per && per !== normalizarPeriodo(periodo)) setPeriodoEstado(per);
    if (mapa.size === 0) {
      if (!emp.noEncontrados.length) toast("No se encontraron marcaciones. Verifique las columnas N° / Nombre / Tiempo (DD/MM/YYYY HH:mm:ss).", "error");
      setTab("planilla");
      return;
    }
    const creados = registrarDesdeAsistencia([...nombres].map(([id, nombre]) => ({ id, nombre })));
    // DÍAS / HORAS / TARD. se guardan en Supabase con origen RELOJ (única vía además del Módulo Creador)
    if (!per) throw new Error("Indique el periodo (ej. SEMANA 41 - OCTUBRE 2026) antes de importar.");
    const filaDe = (trabajador: string, fechas: Map<string, string[]>) => {
      const r = resumirAsistencia(fechas);
      // S/ por hora: se guardan las horas reales de las marcas (los demás: pago por día)
      const porHora = lista.find((x) => x.id === trabajador)?.tipoSueldo === "POR_HORA";
      // detalle: marcas por día, para "Ver días" (tabla tipo Excel) y para justificar faltas
      return { trabajador, ...r, ...(porHora ? { horas: horasReales(fechas) } : {}), detalle: Object.fromEntries(fechas) };
    };
    // Ficha con pago MENSUAL: su asistencia va a la planilla del mes ("MENSUAL - OCTUBRE 2026"), separada por mes
    const esMensual = (id: string) => {
      const t = lista.find((x) => x.id === id);
      return !!t && frecuenciaPagoDe(t) === "MENSUAL";
    };
    const semanales = [...mapa].filter(([id]) => !esMensual(id));
    const porMes = new Map<string, ReturnType<typeof filaDe>[]>();
    [...mapa]
      .filter(([id]) => esMensual(id))
      .forEach(([id, fechas]) => {
        const meses = new Map<string, Map<string, string[]>>();
        fechas.forEach((marcas, fecha) => {
          const pm = periodoMensualDeFecha(fecha);
          if (!pm) return;
          meses.set(pm, (meses.get(pm) ?? new Map()).set(fecha, marcas));
        });
        meses.forEach((f, pm) => porMes.set(pm, [...(porMes.get(pm) ?? []), filaDe(id, f)]));
      });
    // Un Excel más corto que lo ya guardado en el mes (ej. solo una semana) reemplazaría días: se pregunta antes
    for (const [pm, filasMes] of porMes) {
      const menos = filasMes.filter((f) => {
        const previo = asistencia.find((a) => a.id === idAsistencia(pm, f.trabajador));
        return previo && previo.dias > f.dias;
      });
      if (
        menos.length &&
        !confirm(
          `${pm}: ${menos
            .map((f) => `N° ${f.trabajador} ya tiene ${asistencia.find((a) => a.id === idAsistencia(pm, f.trabajador))?.dias} días y este Excel trae ${f.dias}`)
            .join("; ")}.\n\nEl Excel del reloj REEMPLAZA los días del mes (no los suma). ¿Reemplazar? (Cancelar = se conservan los días guardados)`
        )
      )
        porMes.set(pm, filasMes.filter((f) => !menos.includes(f)));
    }
    let n = semanales.length ? await importarAsistenciaReloj(per, semanales.map(([id, fechas]) => filaDe(id, fechas))) : 0;
    for (const [pm, filasMes] of porMes) if (filasMes.length) n += await importarAsistenciaReloj(pm, filasMes);
    const mesesTxt = [...porMes.keys()];
    // Si en el Excel solo vienen trabajadores de pago mensual, se abre directo la planilla del mes
    const soloMensual = !semanales.length && mesesTxt.length > 0;
    // Con los dos tipos: se abre la planilla del mes y un aviso permite ver la de la semana (y viceversa)
    const mixto = semanales.length > 0 && mesesTxt.length > 0;
    const nMes = new Set([...porMes.values()].flat().map((f) => f.trabajador)).size;
    setAvisoMixto(mixto ? { semana: per, mes: mesesTxt[mesesTxt.length - 1], nSemana: semanales.length, nMes } : null);
    if (soloMensual || mixto) {
      setPeriodoEstado(mesesTxt[mesesTxt.length - 1]);
      setFiltro("TODOS");
    }
    // Todo lo importado (la semana y cada mes del Excel) entra a UNA sola tabla de pagos, cada fila en su periodo
    const periodosImport = [...(semanales.length ? [per] : []), ...mesesTxt].map((p) => normalizarPeriodo(p));
    setJuntos(periodosImport.length ? periodosImport : null);
    setExcel({ asistencia: mapa, desde, hasta });
    setRango(soloMensual || mixto ? rangoPeriodoMensual(mesesTxt[mesesTxt.length - 1]) ?? { desde, hasta } : { desde, hasta });
    setTab("planilla");
    const unidos = emp.porNombre.length ? ` · ${emp.porNombre.length} unido(s) por nombre (${emp.porNombre.map((x) => `${x.nombre} → N° ${x.id}`).join(", ")})` : "";
    toast(
      `Asistencia del ${fechaPE(desde)} al ${fechaPE(hasta)} importada en ${[...(semanales.length ? [per] : []), ...mesesTxt].join(" y ")}: ${n} registro(s)${creados ? ` · ${creados} nuevo(s) por completar` : ""}${unidos}${emp.noEncontrados.length ? ` · ${emp.noEncontrados.length} sin vincular` : ""}`
    );
  };

  /** "Vincular" (o "Crear nuevo"): guarda la decisión y vuelve a procesar el mismo Excel para que entre a la planilla. */
  const resolverHuella = async (x: NoEncontrado | { huella: string; nombre: string }, trabajadorId: string | null | "QUITAR") => {
    try {
      if (trabajadorId === "QUITAR") desvincularHuella(x.huella);
      else if (trabajadorId) {
        // Si la huella ya tiene un registro incompleto (creado por el reloj), se fusiona: se borra y su huella queda unida
        const suelto = getTrabajadores().find((t) => t.id === x.huella && t.id !== trabajadorId && !t.fechaIngreso);
        if (suelto) unirDuplicado(x.huella, trabajadorId);
        else vincularHuella(x.huella, trabajadorId);
      }
      else registrarDesdeAsistencia([{ id: x.huella, nombre: x.nombre }]);
      if (ultimasFilas) await procesarAsistencia(ultimasFilas);
    } catch (err) {
      toast(err instanceof Error ? err.message : "No se pudo vincular.", "error");
    }
  };

  const descargarPDF = (t: TrabajadorCalc) => {
    // Ya pagado: la boleta sale del cierre guardado (bruto, AFP, adelantos, bonos y total reales)
    const pago = pagosPeriodo.get(t.id);
    if (pago) return boletaHistorial(pago.historial, pago.fila);
    return ejecutarAsync(async () => {
      // Código global BOL-xxx-AAAA (uno por trabajador y periodo; al volver a descargar se reutiliza)
      const codigo = await codigoBoleta(t.periodoFila || normalizarPeriodo(periodo), t.id, t.nombre, t.totalPagar);
      // Ya pagado: fechas del cierre (asistencia y día del pago); sin pagar: las fechas del periodo y hoy
      const p = t.periodoFila || normalizarPeriodo(periodo);
      const pr = prefijoRegimen(regimenDe(t));
      const claveT = regimenDe(t) === "RH" ? `${p} · RH` : p;
      const cierre = historial.lista.find((h) => h.periodo === claveT || h.periodo === `${p} · ${pr}TODOS` || h.periodo === `${p} · ${pr}${grupoDe(filtroDe(t))}`);
      pdfBoletaPago({
      periodo: t.periodoFila || normalizarPeriodo(periodo),
      id: t.id,
      nombre: t.nombre,
      dni: t.dni,
      cargo: t.cargo,
      sede: t.sede,
      fechaIngreso: t.fechaIngreso,
      pension: afpLabel(t),
      afpPorcentaje: t.afpPorcentaje,
      sueldo: `${sueldoDe(t).label} ${soles(t.sueldo)}`,
      sueldoDiario: t.liq.sueldoDiario,
      valorHora: valorHoraTxt(t.valorHora),
      modo: MODOS_LIQUIDACION[t.liq.modo].label,
      basicoDetalle: t.liq.modo === "HORAS" ? `${horasTxt(t.horas)} h` : `${t.dias} días${t.justificados && !t.liq.manual ? ` (${t.justificados} justif.)` : ""}`,
      basico: t.liq.basico,
      horasExtra: `${horasTxt(t.liq.horasExtra)} h`,
      montoExtra: t.liq.montoExtra,
      bruto: t.bruto,
      descuentoAfp: t.descuentoAfp,
      adelantos: t.adelantosDescuento,
      adelantosDetalle: t.adelantosDetalle,
        conceptos: t.conceptosMonto,
        conceptosDetalle: t.conceptosDetalle.map((c): ConceptoBoleta => ({ tipo: etiquetaTipo(c.tipo), fecha: c.fecha, monto: c.monto, concepto: c.concepto })),
        totalPagar: t.totalPagar,
        asistenciaDesde: cierre?.asistencia_desde || rango.desde || excel?.desde || null,
        asistenciaHasta: cierre?.asistencia_hasta || rango.hasta || excel?.hasta || null,
        fechaPago: cierre?.fecha_cierre ? fechaLocal(cierre.fecha_cierre) : hoy(),
      }, codigo);
    }, "Boleta descargada");
  };

  const importarBtn = !puedeEditar ? null : (
    <label
      className={cn(
        "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-corp px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-vino-900",
        importando && "pointer-events-none opacity-60"
      )}
      title={`Guarda DÍAS, HORAS y TARD. en el periodo ${normalizarPeriodo(periodo)}`}
    >
      <Upload size={16} /> {importando ? "Importando…" : "Importar asistencia"}
      <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={importarAsistencia} disabled={importando} />
    </label>
  );

  const unir = (duplicadoId: string, originalId: string, nombre: string, original: string) => {
    if (!confirm(`¿Eliminar a ${nombre} (N° ${duplicadoId}) y unir su huella a ${original} (N° ${originalId})?\nLas próximas importaciones del reloj sumarán esa huella a ${original}.`)) return;
    ejecutar(() => unirDuplicado(duplicadoId, originalId), `${nombre} eliminado · huella ${duplicadoId} unida a ${original}`);
  };

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {/* El nombre del módulo ya está en la barra superior (Williams 2026-11-16): solo para lectores de pantalla */}
          <h1 className="sr-only">Planilla</h1>
          <p className="mt-1 text-[13px] text-plomo-600">Trabajadores, liquidación del periodo, historial y contratistas</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard/planilla/adelantos"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-plomo-200 bg-surface px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-plomo-50"
          >
            <HandCoins size={16} /> Adelantos
          </Link>
          {puedeEditar && (
            <Button onClick={() => setFicha({ form: trabajadorVacio() })} className="px-4 py-2.5">
              <Plus size={16} /> Registrar trabajador
            </Button>
          )}
          {importarBtn}
        </div>
      </div>

      {duplicados.length > 0 && puedeEditar && (
        <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-800">
          <p className="flex items-center gap-2 font-semibold">
            <Copy size={16} /> {duplicados.length} posible(s) trabajador(es) duplicado(s)
          </p>
          {duplicados.map((d) => (
            <div key={d.duplicado.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface px-3 py-2">
              <span>
                <b>
                  N° {d.duplicado.id} · {d.duplicado.nombre}
                </b>
                {!d.duplicado.fechaIngreso && <span className="ml-1 text-xs text-orange-600">(sin registrar)</span>} parece el mismo que{" "}
                <b>
                  N° {d.original.id} · {d.original.nombre}
                </b>{" "}
                <span className="text-xs text-plomo-500">({d.motivo})</span>
              </span>
              <span className="flex-1" />
              <Button size="sm" variant="danger" onClick={() => unir(d.duplicado.id, d.original.id, d.duplicado.nombre, d.original.nombre)}>
                <Trash2 size={14} /> Eliminar duplicado y unir huella
              </Button>
            </div>
          ))}
        </div>
      )}

      {incompletos.length > 0 && (
        <button
          onClick={() => setTab("trabajadores")}
          className="flex w-full items-center gap-3 rounded-xl border border-orange-300 bg-orange-50 px-5 py-3 text-left text-sm text-orange-800"
        >
          <AlertTriangle size={18} /> {incompletos.length} trabajador(es) sin fecha de ingreso (creados desde el reloj). Complete su ficha.
        </button>
      )}

      <Tabs<Tab>
        enLinea
        // Isla superior propia de Planilla (Tesorería no dibuja la suya mientras Planilla está abierta)
        enBarra
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "planilla", label: "Planilla periodo", icon: <Calculator size={16} /> },
          { id: "contratistas", label: "Contratistas", icon: <Building2 size={16} />, count: nContratistas },
          { id: "trabajadores", label: "Trabajadores", icon: <Users size={16} />, count: incompletos.length },
          ...(verPersonal ? [{ id: "personal" as const, label: "Personal", icon: <ClipboardList size={16} /> }] : []),
          { id: "historial", label: "Historial", icon: <Archive size={16} /> },
        ]}
      />

      {/* ================= TRABAJADORES ================= */}
      {tab === "trabajadores" && (
        <div>
        <QuickActions tab="planilla-trabajadores" onIr={(t) => setTab(t as Tab)} onNuevo={() => setFicha({ form: trabajadorVacio() })} puedeCrear={puedeEditar} />
        <Card id={QA_IDS.listaTrabajadores}>
          <CardHeader
            title="Maestro de trabajadores"
            subtitle={`${trabajadores.filter((t) => t.activo).length} activo(s) · ${trabajadores.filter((t) => !t.activo).length} inactivo(s)${nContratistas ? ` · ${nContratistas} contratista(s) en la pestaña Contratistas / Concesiones` : ""}`}
          />
          {trabajadores.length === 0 ? (
            <div className="p-5">
              <Empty icon={<Users size={28} />} text="Aún no hay trabajadores. Regístrelos o importe la asistencia del reloj." />
            </div>
          ) : (
            <ListaDocs
              tipo="planilla"
              conRef={false}
              extraActivos={verInactivos ? 1 : 0}
              filtrosExtra={
                <label className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-plomo-200 bg-surface px-3 text-sm font-medium text-slate-700">
                  <input type="checkbox" checked={verInactivos} onChange={(e) => setVerInactivos(e.target.checked)} className="h-4 w-4 accent-red-600" /> Mostrar inactivos
                </label>
              }
              filas={listaMaestro.map(
                (t): FilaDoc => ({
                  id: t.id,
                  fecha: t.fechaIngreso || "",
                  subFecha: t.fechaIngreso ? <span className="text-plomo-500">{antiguedad(t.fechaIngreso)}</span> : <span className="font-semibold text-orange-600">Sin fecha de ingreso</span>,
                  contraparte: t.nombre,
                  ref: (
                    <>
                      <span className="font-semibold text-fg">N° {t.id}</span>
                      <span className="ml-1.5 text-xs text-plomo-500">{t.cargo}</span>
                      <span className="ml-2 inline-block align-middle"><Badge estado={t.activo ? "ACTIVO" : "INACTIVO"} /></span>
                    </>
                  ),
                  total: (
                    <>
                      {soles(t.sueldo)}
                      <span className="ml-1 text-xs font-normal text-plomo-500">
                        {sueldoDe(t).label} · pago {frecuenciaPagoDe(t) === "MENSUAL" ? "mensual" : "semanal"}
                      </span>
                    </>
                  ),
                  buscar: `${t.id} ${t.dni ?? ""} ${t.cargo} ${t.sede ?? ""} ${afpLabel(t)}`,
                  tipoDoc: t.cargo,
                  estado: t.activo ? "ACTIVO" : "INACTIVO",
                  claseFila: t.activo ? undefined : "bg-plomo-100 text-slate-400",
                  acciones: (
                    <div className="flex gap-1">
                      <Button size="sm" variant={t.activo ? "secondary" : "ghost"} onClick={() => setFicha({ form: { ...t }, idOriginal: t.id })} title="Ver y editar la ficha del trabajador">
                        <Pencil size={15} /> Ficha
                      </Button>
                      {puedeEditar && !t.fechaIngreso && (
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Eliminar (registro incompleto)"
                          onClick={() => confirm(`¿Eliminar a ${t.nombre} (N° ${t.id})? No tiene ficha completa.`) && ejecutar(() => eliminarTrabajador(t.id), "Trabajador eliminado")}
                        >
                          <Trash2 size={15} className="text-red-600" />
                        </Button>
                      )}
                    </div>
                  ),
                })
              )}
            />
          )}
        </Card>
        </div>
      )}

      {/* ================= PERSONAL (tabla tipo Excel: DNI, sueldo, área, cargo) ================= */}
      {tab === "personal" && verPersonal && <PersonalTabla trabajadores={trabajadores} />}

      {/* ================= PLANILLA DEL PERIODO ================= */}
      {tab === "planilla" && (
        <>
          <PagarAguinaldo
            periodo={normalizarPeriodo(periodo)}
            conceptos={conceptos.lista}
            puedeEditar={puedeEditar && !soloLectura}
            onPagado={() => void conceptos.recargar()}
          />
          {avisoMixto && (
            <div className="rounded-xl border border-plomo-200 border-l-4 border-l-azul-700 bg-surface p-3 text-sm shadow-sm" data-aviso-mixto>
              <p className="font-semibold text-fg">El reloj trajo trabajadores de pago mensual y de pago semanal/diario.</p>
              <p className="mt-1 text-xs text-plomo-600">
                {avisoMixto.nMes} de pago MENSUAL están en «{avisoMixto.mes}». {avisoMixto.nSemana} de pago semanal o diario están en «{avisoMixto.semana}».
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-ver-mes
                  className="rounded-lg bg-azul-700 px-3 py-1.5 text-xs font-semibold text-white"
                  onClick={() => {
                    setPeriodo(avisoMixto.mes);
                    setFiltro("TODOS");
                    const r = rangoPeriodoMensual(avisoMixto.mes);
                    if (r) setRango(r);
                  }}
                >
                  Ver planilla del mes ({avisoMixto.nMes})
                </button>
                <button
                  type="button"
                  data-ver-semana
                  className="rounded-lg border border-plomo-200 px-3 py-1.5 text-xs font-semibold text-azul-700"
                  onClick={() => {
                    setPeriodo(avisoMixto.semana);
                    setFiltro("TODOS");
                    if (excel) setRango({ desde: excel.desde, hasta: excel.hasta });
                  }}
                >
                  Ver planilla de la semana ({avisoMixto.nSemana})
                </button>
                <button type="button" className="px-2 py-1.5 text-xs text-plomo-500 underline" onClick={() => setAvisoMixto(null)}>
                  Entendido
                </button>
              </div>
            </div>
          )}
          <div className="grid gap-3 lg:grid-cols-4">
            <label className="block rounded-xl border border-plomo-200 bg-surface p-3 shadow-sm">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-plomo-500">Periodo</span>
              <Input
                value={periodo}
                onChange={(e) => setPeriodo(e.target.value)}
                list="periodos-planilla"
                placeholder="Se completa al importar (ej. SEMANA 41 - OCTUBRE 2026)"
                className="font-semibold"
                data-periodo
              />
              <datalist id="periodos-planilla">
                {periodosConocidos.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              <span className="mt-2 block text-[13px] font-semibold text-fg" data-semana>
                {sinPeriodo ? "Importe la asistencia o elija un periodo" : etiquetaSemana(periodo, rango.desde, rango.hasta)}
              </span>
              <span className="mt-1 flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label="Inicio de semana"
                  value={rango.desde}
                  max={rango.hasta || undefined}
                  onChange={(e) => setRango((r) => ({ ...r, desde: e.target.value }))}
                  className="w-full rounded-lg border border-plomo-200 px-2 py-1.5 text-xs"
                />
                <span className="text-xs text-plomo-500">al</span>
                <input
                  type="date"
                  aria-label="Fin de semana"
                  value={rango.hasta}
                  min={rango.desde || undefined}
                  onChange={(e) => setRango((r) => ({ ...r, hasta: e.target.value }))}
                  className="w-full rounded-lg border border-plomo-200 px-2 py-1.5 text-xs"
                />
              </span>
            </label>
            <div className="rounded-xl border border-plomo-200 bg-surface p-3 text-sm shadow-sm">
              Trabajadores ({filtroActual.label}): <b>{visibles.length}</b>
              {filtro !== "TODOS" && <span className="text-plomo-500"> de {calculados.length}</span>}
              <p className="text-xs text-plomo-500">
                {excel
                  ? `Excel del ${fechaPE(excel.desde)} al ${fechaPE(excel.hasta)} · ${excel.asistencia.size} trabajador(es)`
                  : delPeriodo.size
                    ? `${delPeriodo.size} con asistencia en el periodo`
                    : "Sin asistencia en este periodo"}
              </p>
              {otraFrecuencia.length > 0 && !juntos && (
                <button
                  type="button"
                  data-otra-frecuencia
                  className="mt-1 text-left text-xs font-semibold text-azul-700 underline"
                  title={otraFrecuencia.map((t) => `N° ${t.id} ${t.nombre}`).join("\n")}
                  onClick={() => {
                    const base = rango.desde || excel?.desde || hoy();
                    const destino = mensualPeriodo ? periodoDeFecha(base) : periodoMensualDeFecha(base);
                    setPeriodo(destino);
                    if (!mensualPeriodo) {
                      setFiltro("TODOS");
                      const r = rangoPeriodoMensual(destino);
                      if (r) setRango(r);
                    }
                  }}
                >
                  {otraFrecuencia.length} de pago {mensualPeriodo ? "semanal" : "mensual"} van en otra planilla → ver{" "}
                  {mensualPeriodo ? "la semana" : periodoMensualDeFecha(rango.desde || excel?.desde || hoy()).toLowerCase()}
                </button>
              )}
            </div>
            <div className="rounded-xl border border-plomo-200 bg-surface p-3 text-sm shadow-sm">
              Básico {soles(totales.basico)} · Extra {soles(totales.extra)}
              <p className="text-xs text-red-600">
                AFP − {soles(totales.afp)} · Adelantos − {soles(totales.adelantos)}{totales.conceptos ? ` · Bonos y viáticos + ${soles(totales.conceptos)}` : ""}
              </p>
            </div>
            <div className="rounded-xl bg-azul-900 p-3 text-sm text-white">
              Total a pagar{filtro !== "TODOS" ? ` (${filtroActual.label})` : ""}: <b className="text-xl text-white">{soles(totales.pagar)}</b>
            </div>
          </div>
          {adelantos.error && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Adelantos: {adelantos.error} (la planilla se calcula sin descontarlos).</p>}
          {calculados.some((t) => !(t.sueldo > 0)) && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-sin-sueldo>
              ⚠️ Sin sueldo definido (se pagan S/ 0.00):{" "}
              <b>
                {calculados
                  .filter((t) => !(t.sueldo > 0))
                  .map((t) => `N° ${t.id} ${t.nombre}`)
                  .join(" · ")}
              </b>
              . Complete el sueldo en su ficha (pestaña Trabajadores).
            </p>
          )}
          {(noEncontrados.length > 0 || detalleImport.length > 0) && (
            <ResultadoImportacion
              detalle={detalleImport}
              noEncontrados={noEncontrados}
              trabajadores={maestro}
              eleccion={eleccion}
              setEleccion={setEleccion}
              editable={puedeEditar}
              onVincular={(x, id) => resolverHuella(x, id)}
              onCrear={(x) => resolverHuella(x, null)}
              onDesvincular={(huella) => resolverHuella({ huella, nombre: "" }, "QUITAR")}
              onCerrar={() => setDetalleImport([])}
              antiguos={
                excel
                  ? [...delPeriodo.values()]
                      .filter((a) => !excel.asistencia.has(a.trabajador) && !noEncontrados.some((x) => x.huella === a.trabajador))
                      .map((a) => ({
                        id: a.trabajador,
                        nombre: maestro.find((t) => t.id === a.trabajador)?.nombre ?? "",
                        dias: a.dias,
                        horas: a.horas ?? 0,
                        origen: a.origen_edicion ?? "-",
                      }))
                      .filter((a) => a.dias > 0 || a.horas > 0)
                  : []
              }
              onLimpiar={(ids) =>
                ejecutarAsync(
                  () => importarAsistenciaReloj(periodo, ids.map((trabajador) => ({ trabajador, dias: 0, horas: 0, tardanzas: 0 }))),
                  `${ids.length} trabajador(es) puestos en 0 en ${normalizarPeriodo(periodo)}`
                )
              }
            />
          )}

          {/* Modo de cálculo */}
          <Card>
            <div className="flex flex-wrap items-end gap-4 p-4">
              <div>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-plomo-500">Régimen de pago</span>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Régimen de pago">
                  {(["PLANILLA", "RH"] as Regimen[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      data-regimen={r}
                      aria-pressed={regimen === r}
                      onClick={() => {
                        setRegimen(r);
                        setFiltro("TODOS");
                      }}
                      className={cn(
                        "rounded-full border px-4 py-2 text-sm font-semibold transition",
                        regimen === r ? "border-azul-900 bg-azul-900 text-white" : "border-plomo-200 bg-surface text-plomo-600 hover:border-azul-900 hover:text-fg"
                      )}
                    >
                      {r === "PLANILLA" ? "Planilla (AFP/ONP)" : "RH (sin AFP)"}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-plomo-500">Tipo de sueldo</span>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por tipo de sueldo">
                  {FILTROS_SUELDO.map((f) => {
                    // Cuenta lo que se verá con ese filtro (con "Solo con asistencia": solo los de la lista de pago)
                    const base = soloAsistencia ? calculados.filter(incluido) : calculados;
                    const n = f.id === "TODOS" ? base.length : base.filter((t) => filtroDe(t) === f.id).length;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        data-filtro={f.id}
                        aria-pressed={filtro === f.id}
                        onClick={() => setFiltro(f.id)}
                        className={cn(
                          "rounded-full border px-4 py-2 text-sm font-semibold transition",
                          filtro === f.id ? "border-azul-900 bg-azul-900 text-white" : "border-plomo-200 bg-surface text-plomo-600 hover:border-azul-900 hover:text-fg"
                        )}
                      >
                        {f.label} <span className={cn("ml-1 text-xs", filtro === f.id ? "text-white/70" : "text-plomo-500")}>{n}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setEditarLista(true)}
                    className="rounded-full border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-100"
                    title="Elegir a mano a quién se paga esta semana"
                  >
                    ✏️ Editar lista manual
                    {listaPeriodo && (listaPeriodo.agregados.length > 0 || listaPeriodo.quitados.length > 0) && (
                      <span className="ml-1 text-xs font-normal">
                        (+{listaPeriodo.agregados.length} / −{listaPeriodo.quitados.length})
                      </span>
                    )}
                  </button>
                </div>
              </div>
              <div>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-plomo-500">Asistencia</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={soloAsistencia}
                  data-solo-asistencia
                  onClick={() => setSoloAsistencia((v) => !v)}
                  className="inline-flex items-center gap-2 rounded-full border border-plomo-200 bg-surface py-1.5 pl-1.5 pr-4 text-sm font-semibold text-fg"
                  title={soloAsistencia ? "Mostrando solo los de la lista de pago (con asistencia o agregados a mano)" : "Mostrando todos los trabajadores"}
                >
                  <span className={cn("relative h-6 w-11 rounded-full transition", soloAsistencia ? "bg-emerald-600" : "bg-plomo-200")}>
                    <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-surface shadow transition-all", soloAsistencia ? "left-[22px]" : "left-0.5")} />
                  </span>
                  {soloAsistencia ? "✓ Solo con asistencia" : "Todos"}
                </button>
              </div>
              <div>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-plomo-500">Modo de cálculo</span>
                <div className="inline-flex overflow-hidden rounded-xl border border-plomo-200">
                  {(Object.keys(MODOS_LIQUIDACION) as ModoLiquidacion[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={!puedeEditar}
                      onClick={() => m !== liq.modo && ejecutar(() => cambiarModo(periodo, m), `Modo: ${MODOS_LIQUIDACION[m].label}`)}
                      className={cn(
                        "px-5 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed",
                        liq.modo === m ? "bg-azul-900 text-white" : "bg-surface text-plomo-600 hover:bg-red-50"
                      )}
                    >
                      {MODOS_LIQUIDACION[m].label.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
              <label>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-plomo-500">Jornada (h)</span>
                <input
                  key={liq.horasJornada}
                  type="number"
                  min={1}
                  max={24}
                  step={0.5}
                  defaultValue={liq.horasJornada}
                  disabled={!puedeEditar}
                  onBlur={(e) => {
                    const n = parseFloat(e.target.value);
                    if (n !== liq.horasJornada) ejecutar(() => cambiarConfig(periodo, { horasJornada: n }), `Jornada: ${n} h`);
                  }}
                  className="w-20 rounded-lg border border-plomo-200 px-3 py-2.5 text-sm font-semibold"
                />
              </label>
              {liq.modo === "DIAS_HORAS" && (
                <label>
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-plomo-500">Recargo h. extra (%)</span>
                  <input
                    key={liq.recargoExtra}
                    type="number"
                    min={0}
                    max={200}
                    defaultValue={liq.recargoExtra}
                    disabled={!puedeEditar}
                    onBlur={(e) => {
                      const n = parseFloat(e.target.value) || 0;
                      if (n !== liq.recargoExtra) ejecutar(() => cambiarConfig(periodo, { recargoExtra: n }), `Recargo: ${n} %`);
                    }}
                    className="w-24 rounded-lg border border-plomo-200 px-3 py-2.5 text-sm font-semibold"
                  />
                </label>
              )}
              <p className="min-w-[240px] flex-1 text-xs text-plomo-500">
                {MODOS_LIQUIDACION[liq.modo].ayuda}. Sueldo diario = mensual / 26 (con pago mensual: / 27, el mes son 27 días) · quincenal / 13 · semanal / 6 (diario: el mismo); sueldo hora = diario / {liq.horasJornada} (por hora: el de su ficha). Tardanza: entrada después de las{" "}
                {HORA_TARDANZA}. Los botones ajustan solo esta planilla: lo del reloj 🔒 no cambia.
              </p>
            </div>
          </Card>

          <Card>
            <CardHeader
              title={`Planilla · ${normalizarPeriodo(periodo)}`}
              subtitle={`${filtroActual.label} · ${visibles.length} trabajador(es)${aPagar.length !== visibles.length ? ` (${aPagar.length} en la lista de pago)` : ""} · liquidación por ${MODOS_LIQUIDACION[liq.modo].label.toLowerCase()} · ${visibles.filter((c) => c.liq.manual).length} con ajuste manual${pagadosIds.size ? ` · ${pagadosIds.size} ya cobrado(s)` : ""}`}
              action={
                <div className="flex flex-wrap gap-2">
                  {importarBtn}
                  {puedeEditar &&
                    (sinPeriodo ? (
                      <span className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Indique el periodo para pagar</span>
                    ) : (
                    periodosVista.map((p) => {
                      const pn = normalizarPeriodo(p);
                      if (juntos && !calculados.some((t) => t.periodoFila === pn)) return null;
                      const rangoP = juntos ? (rangoPeriodo(p) ?? rango) : rango;
                      const filasG = filasFiltradasDe(pn);
                      const aPagarG = aPagar.filter((t) => t.periodoFila === pn);
                      return (
                        <PagarSemanaFiltrada
                          key={`pagar-${pn}`}
                          periodo={pn}
                          grupo={grupoPagoActual}
                          etiqueta={juntos ? `${filtroActual.label} · ${pn}` : filtroActual.label}
                          filas={filasG}
                          rango={rangoP}
                          yaPagado={aPagarG.length > 0 && filasG.length === 0}
                          onPagado={() => {
                            void historial.recargar();
                            void adelantos.recargar();
                          }}
                        />
                      );
                    })
                    ))}
                  {puedeEditar &&
                    !sinPeriodo &&
                    periodosVista.map((p) => {
                      const pn = normalizarPeriodo(p);
                      if (juntos && !calculados.some((t) => t.periodoFila === pn)) return null;
                      const filasC = filasCierreDe(pn);
                      const rangoP = juntos ? (rangoPeriodo(p) ?? rango) : rango;
                      return (
                        <CerrarSemana
                          key={`cerrar-${pn}`}
                          periodo={pn}
                          clave={claveDe(pn)}
                          filas={filasC}
                          rango={rangoP.desde && rangoP.hasta ? rangoP : undefined}
                          yaCerrado={calculados.some((t) => t.periodoFila === pn && incluido(t)) && filasC.length === 0}
                          onCerrado={() => {
                            // Sin esperar a Realtime: el periodo aparece en el historial y los adelantos ya descontados salen de la planilla
                            void historial.recargar();
                            void adelantos.recargar();
                            setTab("historial");
                          }}
                        />
                      );
                    })}
                </div>
              }
            />
            {visibles.length === 0 ? (
              <div className="p-5">
                <Empty
                  icon={<Calculator size={28} />}
                  text={
                    !calculados.length
                      ? "No hay trabajadores activos."
                      : soloAsistencia
                        ? `Ningún trabajador ${filtro === "TODOS" ? "" : `con ${filtroActual.label} `}tiene asistencia en esta semana. Importe la asistencia, use "Editar lista manual" o cambie a "Todos".`
                        : `No hay trabajadores con ${filtroActual.label}.`
                  }
                />
              </div>
            ) : (
              <Table compacto head={["", "Trabajador", "Reloj 🔒", "A liquidar (ajuste manual)", "Básico", "H. extra", "AFP / ONP", "Bonos y viáticos", "Adelantos", "Total a pagar", "Acciones"]}>
                {visibles.map((t) => (
                  <tr key={t.id} className={cn("align-top", !incluido(t) && "bg-plomo-50 opacity-50")}>
                    <Td className="w-8 px-2 text-center text-base">
                      {!incluido(t) ? (
                        <span data-asist="fuera" className="text-slate-400" title="No incluido en la lista de pago de esta semana">
                          —
                        </span>
                      ) : t.tieneAsistencia ? (
                        <span data-asist="reloj" className="text-emerald-600" title="Con asistencia registrada esta semana">
                          ✅
                        </span>
                      ) : (
                        <span data-asist="manual" className="rounded bg-amber-100 px-1" title="Agregado manual - sin asistencia registrada esta semana">
                          ✏️
                        </span>
                      )}
                    </Td>
                    <Td className="min-w-[170px] max-w-[230px] whitespace-normal">
                      <p className="font-semibold text-fg">
                        <span className="mr-1 text-xs text-slate-400">{t.id}</span>
                        {t.nombre}
                        {pagado(t) && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">PAGADO</span>}
                      </p>
                      <p className="text-xs text-plomo-500">
                        {t.liq.porHora ? (
                          <>
                            {soles(t.sueldo)} por hora · horas del reloj (sin jornada)
                          </>
                        ) : (
                          <>
                            {soles(t.sueldo)} {sueldoDe(t).label.toLowerCase()} · diario {soles(t.liq.sueldoDiario)} · hora {valorHoraTxt(t.valorHora)}
                          </>
                        )}
                      </p>
                    </Td>
                    <Td className="text-xs">
                      {/* Lo del reloj (bloqueado): días · horas · tardanzas, en una columna angosta */}
                      <div className="flex w-[74px] flex-col gap-0.5 [&_.readonly-field]:px-1.5 [&_.readonly-field]:text-xs">
                        <CampoBloqueado valor={`${t.reloj.dias} d`} />
                        <CampoBloqueado valor={`${horasTxt(t.reloj.horas)} h`} />
                        <CampoBloqueado valor={`${t.reloj.tardanzas} tard`} alerta={t.reloj.tardanzas > 0} />
                        {t.justificados > 0 && (
                          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-xs font-semibold text-sky-800" title="Días justificados: se pagan como días asistidos" data-justificados={t.id}>
                            +{t.justificados} just.
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setDiasDe(t.id)}
                          className="mt-0.5 flex items-center gap-1 rounded border border-plomo-200 px-1.5 py-0.5 text-[11px] font-semibold text-azul-900 transition hover:border-corp hover:bg-red-50"
                          title="Ver los días asistidos importados (tabla tipo Excel) y justificar faltas"
                          data-ver-dias={t.id}
                        >
                          <CalendarDays size={11} /> Ver días
                        </button>
                      </div>
                      {t.sinHorasReloj && (
                        <p className="mt-1 max-w-[180px] whitespace-normal rounded bg-amber-50 px-1.5 py-1 text-[10px] font-semibold text-amber-800" data-sin-horas>
                          Sin horas del reloj: vuelva a importar la asistencia de esta semana
                        </p>
                      )}
                    </Td>
                    <Td>
                      <LiquidacionCelda periodo={t.periodoFila} trabajadorId={t.id} liq={liqDe(t.periodoFila)} r={t.liq} editable={puedeEditar && !pagado(t)} />
                    </Td>
                    <Td className="text-right">{soles(t.liq.basico)}</Td>
                    <Td className="text-right">{t.liq.montoExtra ? soles(t.liq.montoExtra) : <span className="text-slate-400">-</span>}</Td>
                    <Td className="text-right text-red-600">
                      - {soles(t.descuentoAfp)}
                      <p className="text-[10px] text-plomo-500" title="Sobre el sueldo pagado por los días laborados">{t.afpPorcentaje}% de {soles(t.bruto)}</p>
                    </Td>
                    <Td className="text-right">
                      <button
                        type="button"
                        data-concepto={t.id}
                        onClick={() => setConceptoDe(t)}
                        title={t.conceptosMonto > 0 ? conceptosDe(t, normalizarPeriodo(periodo), conceptos.lista).map((c) => `${etiquetaTipo(c.tipo)} - ${c.concepto || "Sin concepto"}: ${soles(c.monto)}`).join("\n") : "Registrar bono o viático"}
                        className="rounded-md px-1.5 py-0.5 text-right transition hover:bg-emerald-50 hover:ring-1 hover:ring-emerald-200"
                      >
                        {t.conceptosMonto > 0 ? (
                          <>
                            <span className="font-semibold text-emerald-700 underline decoration-dotted underline-offset-4">+ {soles(t.conceptosMonto)}</span>
                            <p className="flex items-center justify-end gap-1 text-[10px] text-plomo-500">
                              <Eye size={11} /> Ver {t.conceptosDetalle.length}
                            </p>
                          </>
                        ) : (
                          <span className="text-slate-400 underline decoration-dotted underline-offset-4">-</span>
                        )}
                      </button>
                    </Td>
                    <Td className="text-right">
                      <button
                        type="button"
                        data-adelanto={t.id}
                        onClick={() => setAdelantoDe(t)}
                        title={t.adelantosPendientes > 0 ? detalleAdelantosTxt(pendientesDe(t, adelantos.grupos)) : "Registrar adelanto"}
                        className="rounded-md px-1.5 py-0.5 text-right transition hover:bg-red-50 hover:ring-1 hover:ring-red-200"
                      >
                      {t.adelantosPendientes > 0 ? (
                        <>
                          <span className="font-semibold text-red-600 underline decoration-dotted underline-offset-4">- {soles(t.adelantosDescuento)}</span>
                          <p className="flex items-center justify-end gap-1 text-[10px] text-plomo-500">
                            <Eye size={11} /> Ver {t.adelantosDetalle.length} adelanto{t.adelantosDetalle.length === 1 ? "" : "s"}
                          </p>
                          {t.adelantosDescuento < t.adelantosPendientes && (
                            <p className="text-[10px] text-amber-700" title="El adelanto que no cabe en el neto queda pendiente para la siguiente planilla">
                              {soles(r2(t.adelantosPendientes - t.adelantosDescuento))} queda pendiente
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-400 underline decoration-dotted underline-offset-4">-</span>
                      )}
                      </button>
                    </Td>
                    <Td className="text-right text-base font-bold text-emerald-700">{soles(t.totalPagar)}</Td>
                    <Td>
                      <div className="flex gap-1">
                        <Button size="sm" onClick={() => setBoletaSel(t)} title="Ver boleta">
                          <Eye size={14} />
                        </Button>
                        <Button size="sm" variant="warning" onClick={() => descargarPDF(t)} title="Descargar PDF">
                          <FileDown size={14} />
                        </Button>
                      </div>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}

      {tab === "historial" && <HistorialPlanilla lista={historial.lista} cargando={historial.cargando} error={historial.error} />}

      {tab === "contratistas" && (
        <div className="space-y-6">
          <ContratistasMaestro trabajadores={maestro} soloLectura={!puedeEditar} />
          <div>
            <h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-fg">
              <Building2 size={18} className="text-rojo" /> Concesiones / servicios externos
            </h2>
            <Contratistas soloLectura={!puedeEditar} />
          </div>
        </div>
      )}

      {/* FICHA DEL TRABAJADOR (registrar / editar / baja / eliminar / historial de pagos) */}
      {ficha && <FichaTrabajador inicial={ficha.form} idOriginal={ficha.idOriginal} soloLectura={!puedeEditar} onClose={() => setFicha(null)} />}

      {/* LISTA MANUAL DE PAGO DE LA SEMANA */}
      {editarLista && (
        <EditarListaSemana
          periodo={normalizarPeriodo(periodo)}
          filas={calculados.filter((t) => t.periodoFila === normalizarPeriodo(periodo)).map((t) => ({
            id: t.id,
            nombre: t.nombre,
            tipo: FILTROS_SUELDO.find((x) => x.id === filtroDe(t))!.label,
            horas: t.reloj.horas,
            tieneAsistencia: t.tieneAsistencia,
            marcado: incluido(t),
            pagado: pagado(t),
          }))}
          onClose={() => setEditarLista(false)}
        />
      )}

      {/* ADELANTOS DEL TRABAJADOR (columna ADELANTOS) */}
      {adelantoDe && (
        <AdelantosTrabajador
          trabajador={adelantoDe}
          periodo={adelantoDe.periodoFila || normalizarPeriodo(periodo)}
          pendientes={pendientesDe(adelantoDe, adelantos.grupos)}
          descontados={adelantoDe.adelantoIds}
          editable={puedeEditar && !pagado(adelantoDe)}
          onClose={() => setAdelantoDe(null)}
          onCambio={() => void adelantos.recargar()}
        />
      )}

      {/* BONOS Y VIÁTICOS (columna BONOS Y VIÁTICOS): se suman al sueldo del periodo y salen en la boleta */}
      {conceptoDe && (
        <ConceptosTrabajador
          trabajador={conceptoDe}
          periodo={conceptoDe.periodoFila || normalizarPeriodo(periodo)}
          pendientes={conceptosDe(conceptoDe, conceptoDe.periodoFila || normalizarPeriodo(periodo), conceptos.lista)}
          editable={puedeEditar && !pagado(conceptoDe)}
          onClose={() => setConceptoDe(null)}
          onCambio={() => void conceptos.recargar()}
        />
      )}

      {/* VER DÍAS: asistencia importada por día + justificar faltas con contraseña */}
      {(() => {
        const t = diasDe ? calculados.find((x) => x.id === diasDe) : null;
        if (!t) return null;
        const sinDetalle = !t.fechasReloj && t.reloj.dias > 0;
        const motivo = !puedeEditar
          ? "Su usuario no puede editar la planilla."
          : pagado(t)
            ? "Esta planilla ya está pagada: no se pueden agregar días."
            : sinDetalle
              ? "Vuelva a importar el Excel del reloj de este periodo para poder justificar días."
              : sinPeriodo
                ? "Indique el periodo."
                : undefined;
        return (
          <AsistenciaDias
            periodo={t.periodoFila || normalizarPeriodo(periodo)}
            trabajador={{ id: t.id, nombre: t.nombre }}
            fechas={t.fechasReloj ?? (t.reloj.dias === 0 ? new Map() : null)}
            diasReloj={t.reloj.dias}
            justificados={t.justificadosLista}
            rango={ventanaDias(t, excel ? { desde: excel.desde, hasta: excel.hasta } : null)}
            editable={!motivo}
            motivoNoEditable={motivo}
            onClose={() => setDiasDe(null)}
          />
        );
      })()}

      {/* MODAL BOLETA */}
      <Modal open={!!boletaSel} onClose={() => setBoletaSel(null)} title="Boleta de pago">
        {boletaSel && (
          <>
            <div className="space-y-1 border-2 border-azul-900 p-4 text-xs">
              <div className="flex justify-between border-b pb-2">
                <b>CV COMBOY VID - BOLETA DE PAGO {periodo}</b>
                <span>D.S. 001-98-TR</span>
              </div>
              <p className="pt-1">
                <b>Trabajador:</b> {boletaSel.nombre} · DNI: {boletaSel.dni || "-"} · N°: {boletaSel.id}
              </p>
              <p>
                <b>Cargo:</b> {boletaSel.cargo} · <b>Ingreso:</b> {fechaPE(boletaSel.fechaIngreso)}
                {boletaSel.sede ? ` · ${boletaSel.sede}` : ""}
              </p>
              <p>
                <b>Sueldo:</b> {sueldoDe(boletaSel).label} {soles(boletaSel.sueldo)} · diario {soles(boletaSel.liq.sueldoDiario)} · hora {valorHoraTxt(boletaSel.valorHora)}
              </p>
              <table className="mt-3 w-full border">
                <thead className="bg-azul-900 text-[11px] uppercase tracking-widest text-white">
                  <tr>
                    <th className="p-2 text-left">Concepto</th>
                    <th className="p-2 text-right">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t">
                    <td className="p-2">
                      Básico ({boletaSel.liq.modo === "HORAS" ? `${horasTxt(boletaSel.horas)} h` : `${boletaSel.dias} días`}
                      {boletaSel.justificados > 0 && !boletaSel.liq.manual ? `, incluye ${boletaSel.justificados} justificado(s)` : ""})
                    </td>
                    <td className="p-2 text-right">{soles(boletaSel.liq.basico)}</td>
                  </tr>
                  {boletaSel.liq.montoExtra > 0 && (
                    <tr className="border-t">
                      <td className="p-2">Horas extra ({horasTxt(boletaSel.liq.horasExtra)} h)</td>
                      <td className="p-2 text-right">{soles(boletaSel.liq.montoExtra)}</td>
                    </tr>
                  )}
                  <tr className="border-t text-red-600">
                    <td className="p-2">
                      Desc. {afpLabel(boletaSel)} {boletaSel.afpPorcentaje}% de {soles(boletaSel.bruto)} (sueldo pagado por {boletaSel.tipoSueldo === "POR_HORA" ? `${horasTxt(boletaSel.horas)} h` : `${boletaSel.dias} días`})
                    </td>
                    <td className="p-2 text-right">- {soles(boletaSel.descuentoAfp)}</td>
                  </tr>
                  {boletaSel.adelantosDetalle.map((a) => (
                    <tr key={a.id} className="border-t text-red-600">
                      <td className="p-2">
                        Adelanto sueldo · {[fechaPE(a.fecha), a.medio_pago, a.motivo || "Sin motivo"].filter(Boolean).join(" - ")}
                      </td>
                      <td className="p-2 text-right">- {soles(a.monto)}</td>
                    </tr>
                  ))}
                  <tr className="border-t bg-amber-100 font-bold">
                    <td className="p-2">NETO A PAGAR</td>
                    <td className="p-2 text-right">{soles(boletaSel.totalPagar)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setBoletaSel(null)}>
                Cerrar
              </Button>
              <Button variant="warning" onClick={() => descargarPDF(boletaSel)}>
                <FileDown size={16} /> Descargar PDF
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
// fix vercel 2