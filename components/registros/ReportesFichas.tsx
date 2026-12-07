"use client";

import { useEffect, useMemo, useState } from "react";
import { BarChart3, Calculator, MessageCircle, Timer, Truck, Users } from "lucide-react";
import { ErpStatsCard, ErpTable, ErpTd } from "@/components/erp";
import { Field, Input, Select } from "@/components/ui";
import { KEYS, fechaPE, hoy, lineasRecepcionOC, soles, useStore } from "@/lib/storage";
import { filasCxC } from "@/lib/ventas";
import { leerRegistros, type Registro } from "@/lib/registros";
import type { Cliente, ComprobanteVenta, Factura, NotaPedido, OrdenCompra } from "@/lib/types";

// Fichas que son reportes calculados con lo que ya está en el sistema (no guardan datos nuevos):
// simulador de margen, recordatorios de cobro, evaluación y tiempos de proveedores, comparar fletes, real vs presupuesto.

export type ReporteFicha = "simulador-margen" | "recordatorios-cobro" | "evaluacion-proveedores" | "tiempos-proveedor" | "comparar-fletes" | "real-vs-presupuesto";

const Cabecera = ({ titulo, texto }: { titulo: string; texto: string }) => (
  <header className="rounded-xl border border-white/[0.08] glass-card px-5 py-4">
    <h1 className="text-2xl font-bold uppercase">{titulo}</h1>
    <p className="text-[13px] text-[#9CA3AF]">{texto}</p>
  </header>
);

const diasEntre = (a?: string, b?: string): number | null => {
  if (!a || !b) return null;
  const d = Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000);
  return Number.isNaN(d) ? null : d;
};
const prom = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, x) => a + x, 0) / xs.length) * 10) / 10 : null);

export function ReportesFichas({ tipo }: { tipo: ReporteFicha }) {
  return (
    <div className="w-full space-y-4 text-white">
      {tipo === "simulador-margen" && <SimuladorMargen />}
      {tipo === "recordatorios-cobro" && <RecordatoriosCobro />}
      {(tipo === "evaluacion-proveedores" || tipo === "tiempos-proveedor") && <Proveedores vista={tipo} />}
      {tipo === "comparar-fletes" && <CompararFletes />}
      {tipo === "real-vs-presupuesto" && <RealVsPresupuesto />}
    </div>
  );
}

// ------------------------------------------------------------ Comercial: simulador de margen
function SimuladorMargen() {
  const [costo, setCosto] = useState("");
  const [gastos, setGastos] = useState("10");
  const [margen, setMargen] = useState("25");
  const [comision, setComision] = useState("0");
  const c = Number(costo) || 0;
  const conGastos = c * (1 + (Number(gastos) || 0) / 100);
  const divisor = 1 - ((Number(margen) || 0) + (Number(comision) || 0)) / 100;
  const sinIgv = divisor > 0 ? conGastos / divisor : 0;
  const conIgv = sinIgv * 1.18;
  const utilidad = sinIgv - conGastos - sinIgv * ((Number(comision) || 0) / 100);
  return (
    <>
      <Cabecera titulo="Simulador de margen" texto="Precio de venta desde el costo (precio de compra con flete o costo de fabricación) más gastos operativos, comisión y la utilidad deseada sobre el precio." />
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/[0.08] glass-card p-5 sm:grid-cols-4">
        <Field label="Costo sin IGV (S/)" hint="De Precios de compra con flete o de la hoja de costo">
          <Input type="number" min={0} step="0.01" value={costo} onChange={(e) => setCosto(e.target.value)} />
        </Field>
        <Field label="Gastos operativos (%)">
          <Input type="number" min={0} step="0.5" value={gastos} onChange={(e) => setGastos(e.target.value)} />
        </Field>
        <Field label="Comisión de venta (% del precio)">
          <Input type="number" min={0} step="0.5" value={comision} onChange={(e) => setComision(e.target.value)} />
        </Field>
        <Field label="Utilidad deseada (% del precio)">
          <Input type="number" min={0} max={90} step="0.5" value={margen} onChange={(e) => setMargen(e.target.value)} />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
        <ErpStatsCard icono={<Calculator size={18} />} titulo="Costo + gastos" valor={soles(conGastos)} />
        <ErpStatsCard icono={<Calculator size={18} />} titulo="Precio mínimo sin IGV" valor={soles(sinIgv)} />
        <ErpStatsCard icono={<Calculator size={18} />} titulo="Precio con IGV" valor={soles(conIgv)} />
        <ErpStatsCard icono={<Calculator size={18} />} titulo="Utilidad por unidad" valor={soles(utilidad)} alerta={utilidad <= 0 && c > 0} />
      </div>
      <p className="text-[12px] text-[#9CA3AF]">Precio sin IGV = (costo × (1 + gastos)) ÷ (1 − utilidad − comisión). No vender por debajo del precio mínimo sin aprobación de descuento.</p>
    </>
  );
}

// ------------------------------------------------------------ Comercial: recordatorios de cobro
function RecordatoriosCobro() {
  const notas = useStore<NotaPedido[]>(KEYS.NOTAS_PEDIDO, []);
  const comprobantes = useStore<ComprobanteVenta[]>(KEYS.COMPROBANTES, []);
  const clientes = useStore<Cliente[]>(KEYS.CLIENTES, []);
  const [vista, setVista] = useState<"vencidas" | "semana" | "todas">("vencidas");
  const filas = useMemo(() => filasCxC(notas, comprobantes).filter((f) => f.saldo > 0.009), [notas, comprobantes]);
  const h = hoy();
  const en7 = new Date(Date.parse(`${h}T12:00:00`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const vencidas = filas.filter((f) => f.vencimiento && f.vencimiento < h);
  const semana = filas.filter((f) => f.vencimiento && f.vencimiento >= h && f.vencimiento <= en7);
  const lista = (vista === "vencidas" ? vencidas : vista === "semana" ? semana : filas).sort((a, b) => (a.vencimiento || "").localeCompare(b.vencimiento || ""));
  const telefono = (doc: string) => (clientes.find((c) => c.numDoc === doc)?.telefono ?? "").replace(/\D/g, "");
  const mensaje = (f: (typeof filas)[number]) =>
    encodeURIComponent(
      `Estimado cliente ${f.cliente}: le recordamos que el documento ${f.documento} por ${soles(f.saldo)} ${f.vencimiento < h ? `venció el ${fechaPE(f.vencimiento)}` : `vence el ${fechaPE(f.vencimiento)}`}. Gracias por su preferencia. COMBOY VID.`
    );
  return (
    <>
      <Cabecera titulo="Recordatorios de cobro" texto="Facturas y notas de pedido por cobrar que vencen esta semana o ya vencieron, con el mensaje de recordatorio listo para WhatsApp." />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ErpStatsCard icono={<MessageCircle size={18} />} titulo="Vencidas" valor={String(vencidas.length)} detalle={soles(vencidas.reduce((a, f) => a + f.saldo, 0))} alerta={vencidas.length > 0} />
        <ErpStatsCard icono={<MessageCircle size={18} />} titulo="Vencen en 7 días" valor={String(semana.length)} detalle={soles(semana.reduce((a, f) => a + f.saldo, 0))} />
        <ErpStatsCard icono={<MessageCircle size={18} />} titulo="Total por cobrar" valor={String(filas.length)} detalle={soles(filas.reduce((a, f) => a + f.saldo, 0))} />
      </div>
      <div className="w-64">
        <Select
          value={vista}
          onChange={(e) => setVista(e.target.value as typeof vista)}
          options={[
            { value: "vencidas", label: "Vencidas" },
            { value: "semana", label: "Vencen en 7 días" },
            { value: "todas", label: "Todas por cobrar" },
          ]}
        />
      </div>
      <ErpTable tarjetas head={["Documento", "Cliente", "Vence", "Días", "Saldo", "Vendedor", "Recordar"]} empty={lista.length === 0} vacio="Nada por recordar.">
        {lista.map((f) => {
          const tel = telefono(f.clienteDoc);
          const d = diasEntre(h, f.vencimiento);
          return (
            <tr key={`${f.origen}-${f.id}`}>
              <ErpTd className="font-semibold">{f.documento}</ErpTd>
              <ErpTd>{f.cliente}</ErpTd>
              <ErpTd>{f.vencimiento ? fechaPE(f.vencimiento) : "-"}</ErpTd>
              <ErpTd className={d !== null && d < 0 ? "font-bold text-[#ff6a5f]" : ""}>{d === null ? "-" : d < 0 ? `${-d} vencida` : d}</ErpTd>
              <ErpTd className="font-semibold">{soles(f.saldo)}</ErpTd>
              <ErpTd>{f.vendedor || "-"}</ErpTd>
              <ErpTd>
                <a
                  href={`https://wa.me/${tel ? (tel.startsWith("51") ? tel : `51${tel}`) : ""}?text=${mensaje(f)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg grad-azul px-3 py-1 text-[12px] font-bold text-white"
                >
                  <MessageCircle size={13} /> WhatsApp
                </a>
              </ErpTd>
            </tr>
          );
        })}
      </ErpTable>
    </>
  );
}

// ------------------------------------------------------------ Logística: evaluación y tiempos de proveedores
function Proveedores({ vista }: { vista: "evaluacion-proveedores" | "tiempos-proveedor" }) {
  const ordenes = useStore<OrdenCompra[]>(KEYS.ORDENES, []);
  const filas = useMemo(() => {
    const m = new Map<string, OrdenCompra[]>();
    ordenes.filter((o) => !o.compraId).forEach((o) => m.set(o.proveedor, [...(m.get(o.proveedor) ?? []), o]));
    return [...m.entries()]
      .map(([proveedor, ocs]) => {
        const recibidas = ocs.filter((o) => o.recepciones?.length);
        const completas = recibidas.filter((o) => lineasRecepcionOC(o).every((l) => l.pendiente <= 0));
        const conFaltante = ocs.filter((o) => o.recepcionCerrada).length;
        const diasPago = ocs.map((o) => diasEntre(o.fecha, o.bancarizacion?.fecha)).filter((d): d is number => d !== null && d >= 0);
        const diasLlegada = recibidas.map((o) => diasEntre(o.bancarizacion?.fecha ?? o.fecha, o.recepciones![o.recepciones!.length - 1].fecha)).filter((d): d is number => d !== null && d >= 0);
        const diasTotal = recibidas.map((o) => diasEntre(o.fecha, o.recepciones![o.recepciones!.length - 1].fecha)).filter((d): d is number => d !== null && d >= 0);
        const cumplimiento = recibidas.length ? Math.round((completas.length / recibidas.length) * 100) : null;
        const plazo = prom(diasLlegada);
        // Puntaje 0-100: 60% cumplimiento (llega completo), 40% rapidez (≤3 días = 40, ≥30 días = 0)
        const rapidez = plazo === null ? null : Math.max(0, Math.min(40, Math.round(40 - ((plazo - 3) * 40) / 27)));
        const puntaje = cumplimiento === null ? null : Math.round(cumplimiento * 0.6 + (rapidez ?? 20));
        return { proveedor, ocs: ocs.length, total: ocs.reduce((a, o) => a + (Number(o.total) || 0), 0), recibidas: recibidas.length, cumplimiento, conFaltante, diasPago: prom(diasPago), plazo, diasTotal: prom(diasTotal), puntaje };
      })
      .sort((a, b) => (vista === "evaluacion-proveedores" ? (b.puntaje ?? -1) - (a.puntaje ?? -1) || b.total - a.total : (a.diasTotal ?? 999) - (b.diasTotal ?? 999)));
  }, [ordenes, vista]);
  const evaluados = filas.filter((f) => f.puntaje !== null);
  return (
    <>
      <Cabecera
        titulo={vista === "evaluacion-proveedores" ? "Evaluación de proveedores" : "Tiempos de entrega por proveedor"}
        texto={
          vista === "evaluacion-proveedores"
            ? "Puntaje de cada proveedor calculado de sus OC: si entrega completo (recepción contra la OC) y qué tan rápido llega después del pago."
            : "Días reales entre la OC, el pago y la llegada al almacén, por proveedor. Se calcula con las recepciones registradas desde la fase 3."
        }
      />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ErpStatsCard icono={<Users size={18} />} titulo="Proveedores con OC" valor={String(filas.length)} />
        <ErpStatsCard icono={<BarChart3 size={18} />} titulo="Con recepciones (evaluables)" valor={String(evaluados.length)} />
        <ErpStatsCard icono={<Timer size={18} />} titulo="Plazo promedio pago → llegada" valor={`${prom(filas.map((f) => f.plazo).filter((x): x is number => x !== null)) ?? "-"} días`} />
      </div>
      <ErpTable
        tarjetas
        head={
          vista === "evaluacion-proveedores"
            ? ["Proveedor", "OC", "Comprado", "Recibidas", "Llega completo", "Cerradas con faltante", "Plazo (días)", "Puntaje"]
            : ["Proveedor", "OC", "OC → pago (días)", "Pago → llegada (días)", "OC → llegada (días)", "Recibidas"]
        }
        empty={filas.length === 0}
        vacio="Aún no hay órdenes de compra."
      >
        {filas.map((f) =>
          vista === "evaluacion-proveedores" ? (
            <tr key={f.proveedor}>
              <ErpTd className="font-semibold">{f.proveedor}</ErpTd>
              <ErpTd>{f.ocs}</ErpTd>
              <ErpTd>{soles(f.total)}</ErpTd>
              <ErpTd>{f.recibidas}</ErpTd>
              <ErpTd>{f.cumplimiento === null ? "-" : `${f.cumplimiento}%`}</ErpTd>
              <ErpTd className={f.conFaltante ? "text-[#ff6a5f]" : ""}>{f.conFaltante}</ErpTd>
              <ErpTd>{f.plazo ?? "-"}</ErpTd>
              <ErpTd className={`font-bold ${f.puntaje === null ? "" : f.puntaje >= 80 ? "text-[#34d399]" : f.puntaje >= 60 ? "text-[#fbbf24]" : "text-[#ff6a5f]"}`}>{f.puntaje ?? "Sin datos"}</ErpTd>
            </tr>
          ) : (
            <tr key={f.proveedor}>
              <ErpTd className="font-semibold">{f.proveedor}</ErpTd>
              <ErpTd>{f.ocs}</ErpTd>
              <ErpTd>{f.diasPago ?? "-"}</ErpTd>
              <ErpTd>{f.plazo ?? "-"}</ErpTd>
              <ErpTd className="font-semibold">{f.diasTotal ?? "-"}</ErpTd>
              <ErpTd>{f.recibidas}</ErpTd>
            </tr>
          )
        )}
      </ErpTable>
    </>
  );
}

// ------------------------------------------------------------ Logística: comparar fletes
function CompararFletes() {
  const ordenes = useStore<OrdenCompra[]>(KEYS.ORDENES, []);
  const [peso, setPeso] = useState("100");
  const filas = useMemo(() => {
    const m = new Map<string, { envios: number; costo: number; kg: number; origenes: Set<string> }>();
    ordenes.forEach((o) => {
      const t = o.transporte;
      if (!t?.fueraArequipa || !t.empresa || !(t.pesoKg ?? 0)) return;
      const costo = t.conIgv === false ? t.costo ?? 0 : (t.costo ?? 0) / 1.18;
      const v = m.get(t.empresa) ?? { envios: 0, costo: 0, kg: 0, origenes: new Set<string>() };
      v.envios++;
      v.costo += costo;
      v.kg += t.pesoKg ?? 0;
      if (t.origen) v.origenes.add(t.origen);
      m.set(t.empresa, v);
    });
    return [...m.entries()].map(([empresa, v]) => ({ empresa, ...v, porKg: v.kg ? v.costo / v.kg : 0 })).sort((a, b) => a.porKg - b.porKg);
  }, [ordenes]);
  const mejor = filas[0];
  return (
    <>
      <Cabecera titulo="Comparar fletes" texto="Costo por kilo de cada empresa de transporte, calculado con las guías de transporte registradas en Logística › Seguimiento (sin IGV)." />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ErpStatsCard icono={<Truck size={18} />} titulo="Empresas con envíos" valor={String(filas.length)} />
        <ErpStatsCard icono={<Truck size={18} />} titulo="Más barata por kg" valor={mejor ? mejor.empresa : "-"} detalle={mejor ? `${soles(mejor.porKg)} / kg` : undefined} />
        <div className="rounded-xl border border-white/[0.08] glass-card p-3">
          <Field label="Simular envío de (kg)">
            <Input type="number" min={1} value={peso} onChange={(e) => setPeso(e.target.value)} />
          </Field>
        </div>
      </div>
      <ErpTable tarjetas head={["Empresa", "Envíos", "Kg enviados", "Costo total sin IGV", "S/ por kg", `Estimado ${peso || 0} kg`, "Orígenes"]} empty={filas.length === 0} vacio="Aún no hay guías de transporte con peso registrado.">
        {filas.map((f, i) => (
          <tr key={f.empresa}>
            <ErpTd className={`font-semibold ${i === 0 ? "text-[#34d399]" : ""}`}>{f.empresa}</ErpTd>
            <ErpTd>{f.envios}</ErpTd>
            <ErpTd>{Math.round(f.kg * 10) / 10}</ErpTd>
            <ErpTd>{soles(f.costo)}</ErpTd>
            <ErpTd className="font-semibold">{soles(f.porKg)}</ErpTd>
            <ErpTd>{soles(f.porKg * (Number(peso) || 0))}</ErpTd>
            <ErpTd>{[...f.origenes].join(", ") || "-"}</ErpTd>
          </tr>
        ))}
      </ErpTable>
    </>
  );
}

// ------------------------------------------------------------ Finanzas: real vs presupuesto
function RealVsPresupuesto() {
  const facturas = useStore<Factura[]>(KEYS.FACTURAS, []);
  const comprobantes = useStore<ComprobanteVenta[]>(KEYS.COMPROBANTES, []);
  const [anio, setAnio] = useState(hoy().slice(0, 4));
  const [presu, setPresu] = useState<Registro[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    leerRegistros("FINANZAS", "presupuesto-area")
      .then((r) => setPresu(r.filter((x) => x.estado !== "ANULADO")))
      .catch((e) => setError((e as Error).message));
  }, []);
  const meses = Array.from({ length: 12 }, (_, i) => `${anio}-${String(i + 1).padStart(2, "0")}`);
  const filas = meses.map((m) => {
    const pg = presu.filter((x) => x.data.mes === m && x.data.tipo === "GASTO").reduce((a, x) => a + (Number(x.data.monto) || 0), 0);
    const pi = presu.filter((x) => x.data.mes === m && x.data.tipo === "INGRESO").reduce((a, x) => a + (Number(x.data.monto) || 0), 0);
    const rg = facturas.filter((f) => (f.fecha ?? "").slice(0, 7) === m).reduce((a, f) => a + (Number(f.total) || 0), 0);
    const ri = comprobantes.filter((c) => (c.fecha ?? "").slice(0, 7) === m && c.estado !== "ANULADO").reduce((a, c) => a + (Number(c.total) || 0), 0);
    return { m, pg, rg, pi, ri };
  });
  const t = filas.reduce((a, f) => ({ pg: a.pg + f.pg, rg: a.rg + f.rg, pi: a.pi + f.pi, ri: a.ri + f.ri }), { pg: 0, rg: 0, pi: 0, ri: 0 });
  const pct = (real: number, plan: number) => (plan > 0 ? `${Math.round((real / plan) * 100)}%` : "-");
  return (
    <>
      <Cabecera
        titulo="Real vs presupuesto"
        texto="Comparación mensual del presupuesto (Presupuesto anual por área) contra los gastos registrados (facturas de compra y gastos) y las ventas emitidas (comprobantes). Por empresa: los gastos aún no se registran por área."
      />
      {error && <p className="rounded-lg border border-[#fbbf24]/40 bg-[#fbbf24]/10 px-4 py-3 text-[13px] text-[#fbbf24]">{error}</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ErpStatsCard icono={<BarChart3 size={18} />} titulo={`Gasto real / presupuesto ${anio}`} valor={pct(t.rg, t.pg)} detalle={`${soles(t.rg)} de ${soles(t.pg)}`} alerta={t.pg > 0 && t.rg > t.pg} />
        <ErpStatsCard icono={<BarChart3 size={18} />} titulo={`Ventas reales / presupuesto ${anio}`} valor={pct(t.ri, t.pi)} detalle={`${soles(t.ri)} de ${soles(t.pi)}`} />
        <div className="rounded-xl border border-white/[0.08] glass-card p-3">
          <Field label="Año">
            <Input type="number" value={anio} onChange={(e) => setAnio(e.target.value)} />
          </Field>
        </div>
      </div>
      <ErpTable tarjetas head={["Mes", "Gasto presupuestado", "Gasto real", "% gasto", "Venta presupuestada", "Venta real", "% venta"]} empty={false}>
        {filas.map((f) => (
          <tr key={f.m}>
            <ErpTd className="font-semibold">{f.m}</ErpTd>
            <ErpTd>{soles(f.pg)}</ErpTd>
            <ErpTd>{soles(f.rg)}</ErpTd>
            <ErpTd className={f.pg > 0 && f.rg > f.pg ? "font-bold text-[#ff6a5f]" : ""}>{pct(f.rg, f.pg)}</ErpTd>
            <ErpTd>{soles(f.pi)}</ErpTd>
            <ErpTd>{soles(f.ri)}</ErpTd>
            <ErpTd>{pct(f.ri, f.pi)}</ErpTd>
          </tr>
        ))}
      </ErpTable>
    </>
  );
}

export default ReportesFichas;
