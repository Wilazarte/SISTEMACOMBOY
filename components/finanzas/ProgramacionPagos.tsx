"use client";

import { useMemo, useState } from "react";
import { CalendarClock, CalendarDays, AlertTriangle, Wallet } from "lucide-react";
import { ErpStatsCard, ErpTable, ErpTd } from "@/components/erp";
import { Button, Field, Input, Modal, Textarea, ejecutar } from "@/components/ui";
import { KEYS, fechaPE, fechaPagoOC, hoy, programarPagoOC, soles, useRol, useStore, vencimientoOC } from "@/lib/storage";
import { irA } from "@/lib/navegacion";
import type { OrdenCompra } from "@/lib/types";

// Finanzas › Pagos › Programación de pagos (fase 3, Williams 2026-12-07). Calendario de las OC por pagar (cada OC es
// la solicitud de pago de Logística) según su forma de pago, o la fecha que Finanzas programe. Agrupa por semana para
// saber cuánta caja se necesita. Programar no paga ni mueve cajas: el pago sigue siendo la bancarización de la OC.

const porPagar = (o: OrdenCompra) => o.estado === "EMITIDA" && !o.bancarizacion && !o.compraId;

/** Lunes de la semana de una fecha (YYYY-MM-DD). */
const lunes = (iso: string): string => {
  const d = new Date(`${iso}T12:00:00`);
  const dia = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dia);
  return d.toISOString().slice(0, 10);
};
const masDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

export function ProgramacionPagos() {
  const [rol] = useRol();
  const ordenes = useStore<OrdenCompra[]>(KEYS.ORDENES, []);
  const [abierta, setAbierta] = useState<OrdenCompra | null>(null);
  const [fecha, setFecha] = useState("");
  const [nota, setNota] = useState("");

  const hoyIso = hoy();
  const semanaActual = lunes(hoyIso);
  const pendientes = useMemo(() => ordenes.filter(porPagar).sort((a, b) => fechaPagoOC(a).localeCompare(fechaPagoOC(b))), [ordenes]);

  const grupos = useMemo(() => {
    const m = new Map<string, { titulo: string; orden: string; ocs: OrdenCompra[] }>();
    for (const o of pendientes) {
      const f = fechaPagoOC(o);
      const sem = lunes(f);
      const clave = f < hoyIso ? "0-vencidas" : `1-${sem}`;
      const titulo =
        f < hoyIso
          ? "Vencidas (ya debieron pagarse)"
          : sem === semanaActual
            ? `Esta semana (${fechaPE(sem)} al ${fechaPE(masDias(sem, 6))})`
            : sem === masDias(semanaActual, 7)
              ? `Próxima semana (${fechaPE(sem)} al ${fechaPE(masDias(sem, 6))})`
              : `Semana del ${fechaPE(sem)} al ${fechaPE(masDias(sem, 6))}`;
      const g = m.get(clave) ?? { titulo, orden: clave, ocs: [] };
      g.ocs.push(o);
      m.set(clave, g);
    }
    return Array.from(m.values()).sort((a, b) => a.orden.localeCompare(b.orden));
  }, [pendientes, hoyIso, semanaActual]);

  const total = (ocs: OrdenCompra[]) => ocs.reduce((s, o) => s + (Number(o.total) || 0), 0);
  const vencidas = pendientes.filter((o) => fechaPagoOC(o) < hoyIso);
  const estaSemana = pendientes.filter((o) => fechaPagoOC(o) >= hoyIso && lunes(fechaPagoOC(o)) === semanaActual);

  const abrir = (o: OrdenCompra) => {
    setAbierta(o);
    setFecha(fechaPagoOC(o) < hoyIso ? hoyIso : fechaPagoOC(o));
    setNota(o.pagoProgramado?.nota ?? "");
  };
  const guardar = () => {
    if (abierta && ejecutar(() => programarPagoOC(abierta.id, fecha, nota, rol), `Pago de la ${abierta.numero} programado para el ${fechaPE(fecha)}`)) setAbierta(null);
  };

  return (
    <div className="w-full space-y-4 text-white">
      <header className="rounded-xl border border-white/[0.08] glass-card px-5 py-4">
        <h1 className="text-2xl font-bold uppercase">Programación de pagos</h1>
        <p className="text-[13px] text-[#9CA3AF]">
          OC por pagar ordenadas por fecha de pago: la de su forma de pago (contado o crédito 15/30/60 días) o la que Finanzas programe. Agrupadas por semana para planificar la caja.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ErpStatsCard icono={<AlertTriangle size={18} />} titulo="Vencidas" valor={String(vencidas.length)} detalle={soles(total(vencidas))} alerta={vencidas.length > 0} />
        <ErpStatsCard icono={<CalendarDays size={18} />} titulo="Esta semana" valor={String(estaSemana.length)} detalle={soles(total(estaSemana))} />
        <ErpStatsCard icono={<Wallet size={18} />} titulo="Total por pagar" valor={String(pendientes.length)} detalle={soles(total(pendientes))} />
      </div>

      {grupos.length === 0 && <p className="rounded-xl border border-white/[0.08] glass-card px-5 py-4 text-[13px]">No hay OC por pagar.</p>}

      {grupos.map((g) => (
        <section key={g.orden} className="space-y-2">
          <h2 className="flex items-center justify-between text-[14px] font-bold uppercase">
            <span className={g.orden.startsWith("0") ? "text-[#ff6a5f]" : ""}>{g.titulo}</span>
            <span>{soles(total(g.ocs))}</span>
          </h2>
          <ErpTable tarjetas head={["Pagar el", "OC", "Proveedor", "Forma de pago", "Vence", "Total", "Programó", "Acción"]} empty={false}>
            {g.ocs.map((o) => (
              <tr key={o.id}>
                <ErpTd className="font-semibold">{fechaPE(fechaPagoOC(o))}</ErpTd>
                <ErpTd>{o.numero}</ErpTd>
                <ErpTd>{o.proveedor}</ErpTd>
                <ErpTd>{String(o.formaPago ?? "-")}</ErpTd>
                <ErpTd>{fechaPE(vencimientoOC(o))}</ErpTd>
                <ErpTd className="font-semibold">{soles(Number(o.total) || 0)}</ErpTd>
                <ErpTd>{o.pagoProgramado ? `${o.pagoProgramado.persona ?? "Finanzas"}${o.pagoProgramado.nota ? ` · ${o.pagoProgramado.nota}` : ""}` : "Por forma de pago"}</ErpTd>
                <ErpTd>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => abrir(o)}>
                      <CalendarClock size={14} /> Programar
                    </Button>
                    <Button size="sm" onClick={() => irA("/dashboard/compras?tab=ordenes&pestana=finanzas&accion=ordenes-oc-os")}>
                      <Wallet size={14} /> Pagar
                    </Button>
                  </div>
                </ErpTd>
              </tr>
            ))}
          </ErpTable>
        </section>
      ))}

      <Modal open={!!abierta} onClose={() => setAbierta(null)} title={`Programar pago · ${abierta?.numero ?? ""}`}>
        {abierta && (
          <div className="space-y-3">
            <p className="text-[13px] text-plomo-500">
              {abierta.proveedor} · {soles(Number(abierta.total) || 0)} · {String(abierta.formaPago ?? "")} · vence {fechaPE(vencimientoOC(abierta))}
            </p>
            <Field label="Fecha de pago">
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </Field>
            <Field label="Nota (opcional)">
              <Textarea value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej. Esperar ingreso de cobranza de Minera X" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAbierta(null)}>
                Cancelar
              </Button>
              <Button onClick={guardar}>Guardar</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default ProgramacionPagos;
