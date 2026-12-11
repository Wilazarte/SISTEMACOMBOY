"use client";

import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, HandCoins, X } from "lucide-react";
import { Button, Card, CardHeader, Field, Input, Select, Table, Td, cn } from "@/components/ui";
import { KEYS, fechaPE, soles, useStore } from "@/lib/storage";
import type { Cliente, CobroVenta, ComprobanteVenta, MovimientoCajaManual, NotaPedido } from "@/lib/types";
import { clientesInternos, cobrosVigentes, esCobroInterno } from "@/lib/cobros";
import { guardarExcel } from "@/lib/guardarArchivo";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];

type Origen = "COMPROBANTE" | "NP" | "MANUAL" | "TRASLADO";
const ORIGEN: Record<Origen, { label: string; cls: string }> = {
  COMPROBANTE: { label: "Cobro comprobante", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  NP: { label: "Cobro nota de pedido", cls: "bg-sky-50 text-sky-800 ring-sky-200" },
  MANUAL: { label: "Ingreso a caja", cls: "bg-plomo-100 text-plomo-600 ring-plomo-200" },
  // Cobros de NP a la propia tienda de Secocha: traslado entre sedes, no es ingreso (solo se ven si se filtran)
  TRASLADO: { label: "Traslado interno (no es ingreso)", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
};

/** Una fila del registro: un cobro de Ventas o un ingreso manual de caja (Estados de cuenta). */
interface FilaIngreso {
  id: string;
  fecha: string;
  origen: Origen;
  cliente: string;
  documento: string;
  medio: string;
  caja: string;
  referencia: string;
  detalle: string;
  monto: number;
  usuario: string;
}

const deCobro = (c: CobroVenta, interno: boolean): FilaIngreso => ({
  id: `c-${c.id}`,
  fecha: c.fecha,
  origen: interno ? "TRASLADO" : c.npId ? "NP" : "COMPROBANTE",
  cliente: c.cliente || "",
  documento: c.npId ? c.npNumero || "" : c.comprobanteNumero || "",
  medio: c.medio,
  caja: c.cuenta || "",
  referencia: c.referencia || "",
  detalle: c.observacion || "",
  monto: Number(c.monto) || 0,
  usuario: c.usuario || "",
});

const deManual = (m: MovimientoCajaManual): FilaIngreso => ({
  id: `m-${m.id}`,
  fecha: m.fecha,
  origen: "MANUAL",
  cliente: m.proveedor || "",
  documento: m.documento || "",
  medio: "CAJA",
  caja: m.cuenta,
  referencia: "",
  detalle: m.concepto,
  monto: Number(m.monto) || 0,
  usuario: m.usuario || "",
});

const unicos = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
const ultimoDia = (anio: number, mes: number) => new Date(anio, mes, 0).getDate();

/**
 * Contabilidad › Ingresos y cobros (Williams 2026-12-11): todos los cobros de Ventas (comprobantes y notas de pedido)
 * y los ingresos manuales de caja, con filtros por periodo, fechas, cliente, caja de destino, medio y origen.
 * Solo lectura: los cobros se registran en Cuentas por cobrar y los ingresos de caja en Estados de cuenta.
 */
export function RegistroIngresos({ anio, mes }: { anio: number; mes: number | null }) {
  const cobrosTodos = useStore<CobroVenta[]>(KEYS.COBROS, []);
  const comprobantes = useStore<ComprobanteVenta[]>(KEYS.COMPROBANTES, []);
  const notas = useStore<NotaPedido[]>(KEYS.NOTAS_PEDIDO, []);
  const maestroClientes = useStore<Cliente[]>(KEYS.CLIENTES, []);
  // Sin los cobros de comprobantes o NP anulados (lib/cobros.ts)
  const cobros = useMemo(() => cobrosVigentes(cobrosTodos, comprobantes, notas), [cobrosTodos, comprobantes, notas]);
  const manuales = useStore<MovimientoCajaManual[]>(KEYS.MOV_CAJA, []);

  const inicioPeriodo = mes ? `${anio}-${String(mes).padStart(2, "0")}-01` : `${anio}-01-01`;
  const finPeriodo = mes ? `${anio}-${String(mes).padStart(2, "0")}-${ultimoDia(anio, mes)}` : `${anio}-12-31`;
  const nombrePeriodo = mes ? `${MESES[mes - 1]} ${anio}` : `Año ${anio}`;

  const [desde, setDesde] = useState(inicioPeriodo);
  const [hasta, setHasta] = useState(finPeriodo);
  const [cliente, setCliente] = useState("");
  const [caja, setCaja] = useState("");
  const [medio, setMedio] = useState("");
  const [origen, setOrigen] = useState<Origen | "">("");
  const [q, setQ] = useState("");

  // Al cambiar el periodo (Año / Mes de Contabilidad) el rango de fechas vuelve al del periodo
  useEffect(() => {
    setDesde(inicioPeriodo);
    setHasta(finPeriodo);
  }, [inicioPeriodo, finPeriodo]);

  const internos = useMemo(() => clientesInternos(maestroClientes), [maestroClientes]);
  const todas = useMemo(
    () =>
      [...cobros.map((c) => deCobro(c, esCobroInterno(c, notas, comprobantes, internos))), ...manuales.filter((m) => m.tipo === "INGRESO").map(deManual)].sort(
        (a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id)
      ),
    [cobros, manuales, notas, comprobantes, internos]
  );
  const clientes = useMemo(() => unicos(todas.map((f) => f.cliente)), [todas]);
  const cajas = useMemo(() => unicos(todas.map((f) => f.caja)), [todas]);

  const texto = q.trim().toLowerCase();
  const lista = todas.filter(
    (f) =>
      (!desde || f.fecha >= desde) &&
      (!hasta || f.fecha <= hasta) &&
      (!cliente || f.cliente === cliente) &&
      (!caja || f.caja === caja) &&
      (!medio || f.medio === medio) &&
      // Sin filtro de origen no salen los traslados internos (no son ingresos)
      (origen ? f.origen === origen : f.origen !== "TRASLADO") &&
      (!texto || `${f.cliente} ${f.documento} ${f.referencia} ${f.detalle} ${f.caja} ${f.usuario}`.toLowerCase().includes(texto))
  );

  const total = lista.reduce((a, f) => a + f.monto, 0);
  const porCaja = Object.entries(
    lista.reduce<Record<string, number>>((acc, f) => ((acc[f.caja || "Sin caja"] = (acc[f.caja || "Sin caja"] ?? 0) + f.monto), acc), {})
  ).sort((a, b) => b[1] - a[1]);

  const filtrosActivos = [cliente, caja, medio, origen, q.trim(), desde !== inicioPeriodo || hasta !== finPeriodo ? "x" : ""].filter(Boolean).length;
  const limpiar = () => {
    setDesde(inicioPeriodo);
    setHasta(finPeriodo);
    setCliente("");
    setCaja("");
    setMedio("");
    setOrigen("");
    setQ("");
  };

  // xlsx se carga solo al exportar (no pesa en la pantalla)
  const exportarExcel = async () => {
    const XLSX = await import("xlsx");
    const filas = lista.map((f) => ({
      Fecha: fechaPE(f.fecha),
      Origen: ORIGEN[f.origen].label,
      Cliente: f.cliente,
      Documento: f.documento,
      Medio: f.medio,
      "Caja / banco destino": f.caja,
      "N° operación": f.referencia,
      Detalle: f.detalle,
      Monto: f.monto,
      Usuario: f.usuario,
    }));
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas), "Ingresos y cobros");
    await guardarExcel(libro, `Ingresos-cobros-${desde || "inicio"}-a-${hasta || "hoy"}.xlsx`);
  };

  const rango = desde === inicioPeriodo && hasta === finPeriodo ? nombrePeriodo : `${desde ? fechaPE(desde) : "inicio"} – ${hasta ? fechaPE(hasta) : "hoy"}`;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Resumen titulo="Total ingresado" valor={soles(total)} detalle={`${lista.length} registro(s) · ${rango}`} destacado />
        {porCaja.slice(0, 3).map(([nombre, monto]) => (
          <button
            key={nombre}
            type="button"
            onClick={() => setCaja(caja === nombre ? "" : nombre === "Sin caja" ? "" : nombre)}
            className={cn("rounded-xl border bg-surface/80 p-4 text-left shadow-card transition", caja === nombre ? "border-[#2a7bff] ring-2 ring-[#2a7bff]/40" : "border-plomo-200 hover:border-plomo-500/40")}
          >
            <Resumen titulo={nombre} valor={soles(monto)} detalle={`${((monto / (total || 1)) * 100).toFixed(1)}% del total`} plano />
          </button>
        ))}
      </div>

      <Card>
        <CardHeader
          title={`Registro de ingresos y cobros · ${rango}`}
          subtitle="Cobros de Ventas (comprobantes y notas de pedido) e ingresos manuales a caja. Los cobros se registran en Cuentas por cobrar; los ingresos de caja, en Estados de cuenta."
          action={
            <Button variant="secondary" onClick={exportarExcel} disabled={!lista.length}>
              <FileSpreadsheet size={15} /> Exportar Excel
            </Button>
          }
        />
        <div className="grid gap-3 border-b border-plomo-200 px-5 pb-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <Field label="Desde">
            <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
          </Field>
          <Field label="Hasta">
            <Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
          </Field>
          <Field label="Cliente">
            <Select value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Todos los clientes" options={clientes.map((c) => ({ value: c, label: c }))} />
          </Field>
          <Field label="Caja / banco destino">
            <Select value={caja} onChange={(e) => setCaja(e.target.value)} placeholder="Todas las cajas" options={cajas.map((c) => ({ value: c, label: c }))} />
          </Field>
          <Field label="Medio">
            <Select value={medio} onChange={(e) => setMedio(e.target.value)} placeholder="Caja y banco" options={[{ value: "CAJA", label: "Caja (efectivo)" }, { value: "BANCO", label: "Banco" }]} />
          </Field>
          <Field label="Origen">
            <Select
              value={origen}
              onChange={(e) => setOrigen(e.target.value as Origen | "")}
              placeholder="Todos"
              options={(Object.keys(ORIGEN) as Origen[]).map((o) => ({ value: o, label: ORIGEN[o].label }))}
            />
          </Field>
          <Field label="Buscar">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Doc., N° operación, detalle…" aria-label="Buscar" />
          </Field>
          {filtrosActivos > 0 && (
            <div className="flex items-end">
              <Button variant="ghost" onClick={limpiar}>
                <X size={14} /> Limpiar filtros
              </Button>
            </div>
          )}
        </div>
        <Table head={["Fecha", "Origen", "Cliente", "Documento", "Medio", "Caja / banco destino", "N° operación", "Detalle", "Monto", "Usuario"]} empty={lista.length === 0}>
          {lista.map((f) => (
            <tr key={f.id}>
              <Td className="whitespace-nowrap">{fechaPE(f.fecha)}</Td>
              <Td>
                <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1", ORIGEN[f.origen].cls)}>{ORIGEN[f.origen].label}</span>
              </Td>
              <Td className="max-w-[220px] truncate font-medium text-fg">{f.cliente || "-"}</Td>
              <Td className="whitespace-nowrap">{f.documento || "-"}</Td>
              <Td>{f.medio === "BANCO" ? "Banco" : "Caja"}</Td>
              <Td className="max-w-[220px] truncate">{f.caja || "-"}</Td>
              <Td className="whitespace-nowrap">{f.referencia || "-"}</Td>
              <Td className="max-w-[260px] truncate">{f.detalle || "-"}</Td>
              <Td className="whitespace-nowrap text-right font-semibold text-emerald-700">{soles(f.monto)}</Td>
              <Td className="max-w-[160px] truncate text-plomo-500">{f.usuario}</Td>
            </tr>
          ))}
          {lista.length > 0 && (
            <tr className="bg-plomo-50 font-semibold">
              <Td>{null}</Td>
              <Td>{null}</Td>
              <Td>{null}</Td>
              <Td>{null}</Td>
              <Td>{null}</Td>
              <Td>{null}</Td>
              <Td>{null}</Td>
              <Td className="text-right">TOTAL</Td>
              <Td className="whitespace-nowrap text-right text-emerald-700">{soles(total)}</Td>
              <Td>{null}</Td>
            </tr>
          )}
        </Table>
      </Card>
    </div>
  );
}

function Resumen({ titulo, valor, detalle, destacado, plano }: { titulo: string; valor: string; detalle: string; destacado?: boolean; plano?: boolean }) {
  const cuerpo = (
    <>
      <p className="flex items-center gap-2 truncate text-xs font-semibold uppercase tracking-wide text-plomo-500">
        <HandCoins size={14} /> {titulo}
      </p>
      <p className={cn("mt-1 text-2xl font-bold", destacado ? "text-emerald-700" : "text-fg")}>{valor}</p>
      <p className="text-xs text-plomo-500">{detalle}</p>
    </>
  );
  return plano ? cuerpo : <div className="rounded-xl border border-plomo-200 bg-surface/80 p-4 shadow-card">{cuerpo}</div>;
}
