"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, Clock, FileText, Wallet } from "lucide-react";
import { ErpStatsCard, ErpTable, ErpTd } from "@/components/erp";
import { KEYS, estadoRecepcionOC, fechaPE, soles, useStore } from "@/lib/storage";
import { irA } from "@/lib/navegacion";
import type { OrdenCompra } from "@/lib/types";
import { responsableDe } from "@/lib/quien";

// Solicitudes de pago (Williams, 2026-12-07): "la solicitud de pago de Logística a Finanzas es la orden de compra;
// Finanzas no paga sin OC". Logística emite la OC (Compras › Órdenes); aquí Finanzas ve las OC por pagar y las paga
// con la bancarización de siempre. Logística ve la misma lista en modo consulta para saber si su OC ya se pagó.
// Solo lee las OC (tabla compras, tipo orden): no cambia ni borra ningún dato.

/** OC esperando pago: emitida y sin bancarizar. Las que nacen de una compra con stock (APROBADA) ya están pagadas. */
const porPagar = (o: OrdenCompra) => o.estado === "EMITIDA" && !o.bancarizacion;
const pagada = (o: OrdenCompra) => !!o.bancarizacion || ["BANCARIZADA", "FACTURADA", "EN_GUIA", "FINALIZADA"].includes(o.estado);

const diasDesde = (iso: string): number => {
  const t = Date.parse(iso.slice(0, 10));
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((Date.now() - t) / 86_400_000));
};

const TEXTO_RECEPCION = { SIN_RECEPCION: "Por llegar", PARCIAL: "Parcial", COMPLETA: "Completa", CERRADA_CON_FALTANTE: "Cerrada con faltante" } as const;

const emitidaPor = (o: OrdenCompra): string => responsableDe(o.historial?.[0]) ?? "-";

export function SolicitudesPago({ modo }: { modo: "finanzas" | "logistica" }) {
  const ordenes = useStore<OrdenCompra[]>(KEYS.ORDENES, []);
  const [vista, setVista] = useState<"pendientes" | "pagadas">("pendientes");

  const pendientes = useMemo(() => ordenes.filter(porPagar).sort((a, b) => a.fecha.localeCompare(b.fecha)), [ordenes]);
  const pagadas = useMemo(
    () => ordenes.filter((o) => !o.compraId && pagada(o)).sort((a, b) => (b.bancarizacion?.fecha ?? b.fecha).localeCompare(a.bancarizacion?.fecha ?? a.fecha)).slice(0, 100),
    [ordenes]
  );
  const total = pendientes.reduce((s, o) => s + (Number(o.total) || 0), 0);
  const vencidas = pendientes.filter((o) => diasDesde(o.fecha) > 7).length;
  const lista = vista === "pendientes" ? pendientes : pagadas;

  // Pagar = la bancarización de la OC en Tesorería (misma pantalla y reglas de siempre)
  const pagar = (id: string) => irA(`/dashboard/compras?tab=ordenes&pestana=finanzas&oc=${encodeURIComponent(id)}`);

  return (
    <div className="w-full space-y-4 text-white">
      <header className="rounded-xl border border-white/[0.08] glass-card px-5 py-4">
        <h1 className="text-2xl font-bold uppercase">{modo === "finanzas" ? "Solicitudes de pago" : "Estado de pago de mis OC"}</h1>
        <p className="text-[13px] text-[#9CA3AF]">
          {modo === "finanzas"
            ? "Cada orden de compra emitida por Logística es una solicitud de pago. Sin OC no hay pago a proveedores."
            : "Las OC que emite Logística llegan a Finanzas como solicitud de pago. Aquí ve si ya se pagaron."}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ErpStatsCard icono={<FileText size={18} />} titulo="OC por pagar" valor={String(pendientes.length)} detalle={soles(total)} />
        <ErpStatsCard icono={<Clock size={18} />} titulo="Más de 7 días esperando" valor={String(vencidas)} alerta={vencidas > 0} />
        <ErpStatsCard icono={<CheckCircle2 size={18} />} titulo="Pagadas (últimas)" valor={String(pagadas.length)} />
      </div>

      <div className="flex gap-2">
        {(["pendientes", "pagadas"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setVista(v)}
            className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold ${vista === v ? "grad-azul text-white" : "btn-glass text-[#D1D5DB]"}`}
          >
            {v === "pendientes" ? "Por pagar" : "Pagadas"}
          </button>
        ))}
      </div>

      <ErpTable
        tarjetas
        head={["OC", "Fecha", "Proveedor", "RUC", "Forma de pago", "Total", vista === "pendientes" ? "Días esperando" : "Pagada", "Emitida por", "Recepción en almacén", ...(modo === "finanzas" && vista === "pendientes" ? ["Acción"] : [])]}
        empty={lista.length === 0}
        vacio={vista === "pendientes" ? "No hay OC por pagar." : "Aún no hay OC pagadas."}
      >
        {lista.map((o) => {
          const dias = diasDesde(o.fecha);
          return (
            <tr key={o.id}>
              <ErpTd className="font-semibold">{o.numero}</ErpTd>
              <ErpTd>{fechaPE(o.fecha)}</ErpTd>
              <ErpTd>{o.proveedor}</ErpTd>
              <ErpTd>{o.ruc}</ErpTd>
              <ErpTd>{String(o.formaPago ?? "-")}</ErpTd>
              <ErpTd className="font-semibold">{soles(Number(o.total) || 0)}</ErpTd>
              <ErpTd className={vista === "pendientes" && dias > 7 ? "text-[#ff6a5f]" : ""}>
                {vista === "pendientes" ? `${dias} día${dias === 1 ? "" : "s"}` : fechaPE(o.bancarizacion?.fecha ?? o.fecha)}
              </ErpTd>
              <ErpTd>{emitidaPor(o)}</ErpTd>
              <ErpTd>{TEXTO_RECEPCION[estadoRecepcionOC(o)]}</ErpTd>
              {modo === "finanzas" && vista === "pendientes" && (
                <ErpTd>
                  <button type="button" onClick={() => pagar(o.id)} className="inline-flex items-center gap-1.5 rounded-lg grad-azul px-3 py-1 text-[12px] font-bold text-white">
                    <Wallet size={14} /> Pagar
                  </button>
                </ErpTd>
              )}
            </tr>
          );
        })}
      </ErpTable>
    </div>
  );
}

export default SolicitudesPago;
