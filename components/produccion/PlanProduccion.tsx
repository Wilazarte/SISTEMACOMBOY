"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, Clock, Factory, Plus, Recycle, Timer } from "lucide-react";
import { ErpStatsCard, ErpTable, ErpTd } from "@/components/erp";
import { Button, Field, Input, Modal, Select, Textarea, ejecutar } from "@/components/ui";
import { KEYS, fechaPE, hoy, soles, useStore } from "@/lib/storage";
import type { OrdenProduccion } from "@/lib/produccion";
import {
  ETAPAS_PRODUCCION,
  PRIORIDADES,
  colaProduccion,
  costoIncidencias,
  costoMaterial,
  diasParaEntrega,
  estandarSugerido,
  fijarEstandarOP,
  programarOP,
  registrarIncidenciaOP,
  reportarHorasOP,
  tiemposOP,
} from "@/lib/produccionPlan";

// Producción · fase 4 (Williams 2026-12-07): programación de OP, tiempo estándar vs real y merma/retrabajo.
// Una sola pantalla con tres vistas; cada una tiene su entrada en el INICIO de Producción.

export type VistaPlan = "programacion" | "tiempos" | "merma";

const TITULOS: Record<VistaPlan, [string, string]> = {
  programacion: ["Programación de producción", "Cola de órdenes de producción abiertas por prioridad y fecha comprometida. Las atrasadas salen en rojo."],
  tiempos: ["Tiempo estándar vs real", "Horas estándar por etapa (se proponen las de la última OP del mismo modelo) contra las horas reales reportadas."],
  merma: ["Merma y retrabajo", "Material perdido y trabajo repetido en cada OP, con su costo. Sirve para bajar desperdicio y subir el margen."],
};

const opcionesEtapa = ETAPAS_PRODUCCION.map((e) => ({ value: e, label: e }));

export function PlanProduccion({ vista }: { vista: VistaPlan }) {
  const ops = useStore<OrdenProduccion[]>(KEYS.PRODUCCION, []);
  const [sel, setSel] = useState<OrdenProduccion | null>(null);
  const [modal, setModal] = useState<null | "programar" | "estandar" | "horas" | "incidencia">(null);
  const cola = useMemo(() => colaProduccion(ops), [ops]);
  const todas = useMemo(() => ops.filter((o) => o.estado !== "ANULADA").sort((a, b) => b.fecha.localeCompare(a.fecha)), [ops]);
  const atrasadas = cola.filter((o) => (diasParaEntrega(o) ?? 1) < 0);
  const [titulo, subtitulo] = TITULOS[vista];

  // Formularios
  const [prog, setProg] = useState<{ prioridad: 1 | 2 | 3; fechaComprometida: string; responsable: string }>({ prioridad: 2, fechaComprometida: "", responsable: "" });
  const [est, setEst] = useState<Record<string, string>>({});
  const [hr, setHr] = useState({ etapa: "", horas: "", fecha: hoy(), nota: "" });
  const [inc, setInc] = useState({ tipo: "MERMA" as "MERMA" | "RETRABAJO", etapa: "", descripcion: "", material: "", cantidad: "", unidad: "UND", horas: "", costo: "", causa: "", fecha: hoy() });

  const abrir = (o: OrdenProduccion, m: NonNullable<typeof modal>) => {
    setSel(o);
    setModal(m);
    if (m === "programar") setProg({ prioridad: o.prioridad ?? 2, fechaComprometida: o.fechaComprometida ?? "", responsable: o.responsable ?? "" });
    if (m === "estandar") {
      const base = o.estandar?.length ? o.estandar : estandarSugerido(o.modelo, ops);
      setEst(Object.fromEntries(ETAPAS_PRODUCCION.map((e) => [e, String(base.find((x) => x.etapa === e)?.horas ?? "")])));
    }
    if (m === "horas") setHr({ etapa: "", horas: "", fecha: hoy(), nota: "" });
    if (m === "incidencia") setInc({ tipo: "MERMA", etapa: "", descripcion: "", material: "", cantidad: "", unidad: "UND", horas: "", costo: "", causa: "", fecha: hoy() });
  };
  const cerrar = () => setModal(null);

  const guardar = () => {
    if (!sel) return;
    let ok = false;
    if (modal === "programar") ok = ejecutar(() => programarOP(sel.id, prog), `${sel.id} programada`);
    if (modal === "estandar")
      ok = ejecutar(() => fijarEstandarOP(sel.id, Object.entries(est).map(([etapa, h]) => ({ etapa, horas: Number(h) || 0 }))), `Tiempo estándar de la ${sel.id} guardado`);
    if (modal === "horas") ok = ejecutar(() => reportarHorasOP(sel.id, { ...hr, horas: Number(hr.horas) }), `Horas reportadas en la ${sel.id}`);
    if (modal === "incidencia")
      ok = ejecutar(
        () =>
          registrarIncidenciaOP(sel.id, {
            tipo: inc.tipo,
            etapa: inc.etapa,
            fecha: inc.fecha,
            descripcion: inc.descripcion,
            ...(inc.tipo === "MERMA" ? { material: inc.material, cantidad: Number(inc.cantidad), unidad: inc.unidad } : { horas: Number(inc.horas) }),
            costo: Number(inc.costo),
            ...(inc.causa.trim() ? { causa: inc.causa.trim() } : {}),
          }),
        `${inc.tipo === "MERMA" ? "Merma" : "Retrabajo"} registrado en la ${sel.id}`
      );
    if (ok) cerrar();
  };

  // Totales para la cabecera
  const totalMerma = todas.reduce((s, o) => s + costoIncidencias(o, "MERMA"), 0);
  const totalRetrabajo = todas.reduce((s, o) => s + costoIncidencias(o, "RETRABAJO"), 0);
  const conTiempos = todas.filter((o) => (o.estandar?.length ?? 0) > 0 && (o.horasReales?.length ?? 0) > 0);
  const desvio = conTiempos.reduce((s, o) => {
    const t = tiemposOP(o);
    return s + (t.real - t.estandar);
  }, 0);

  const lista = vista === "programacion" ? cola : todas;

  return (
    <div className="w-full space-y-4 text-white">
      <header className="rounded-xl border border-white/[0.08] glass-card px-5 py-4">
        <h1 className="text-2xl font-bold uppercase">{titulo}</h1>
        <p className="text-[13px] text-[#9CA3AF]">{subtitulo}</p>
      </header>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {vista === "programacion" && (
          <>
            <ErpStatsCard icono={<Factory size={18} />} titulo="OP en fabricación" valor={String(cola.length)} />
            <ErpStatsCard icono={<AlertTriangle size={18} />} titulo="Atrasadas" valor={String(atrasadas.length)} alerta={atrasadas.length > 0} />
            <ErpStatsCard icono={<CalendarClock size={18} />} titulo="Sin fecha comprometida" valor={String(cola.filter((o) => !o.fechaComprometida).length)} />
          </>
        )}
        {vista === "tiempos" && (
          <>
            <ErpStatsCard icono={<Timer size={18} />} titulo="OP con estándar y horas" valor={String(conTiempos.length)} />
            <ErpStatsCard icono={<Clock size={18} />} titulo="Desvío total (h)" valor={`${desvio > 0 ? "+" : ""}${Math.round(desvio * 10) / 10}`} alerta={desvio > 0} />
            <ErpStatsCard icono={<Factory size={18} />} titulo="OP sin estándar" valor={String(todas.filter((o) => !o.estandar?.length && o.estado === "EN_FABRICACION").length)} />
          </>
        )}
        {vista === "merma" && (
          <>
            <ErpStatsCard icono={<Recycle size={18} />} titulo="Costo de merma" valor={soles(totalMerma)} alerta={totalMerma > 0} />
            <ErpStatsCard icono={<Clock size={18} />} titulo="Costo de retrabajo" valor={soles(totalRetrabajo)} alerta={totalRetrabajo > 0} />
            <ErpStatsCard icono={<AlertTriangle size={18} />} titulo="Registros" valor={String(todas.reduce((s, o) => s + (o.incidencias?.length ?? 0), 0))} />
          </>
        )}
      </div>

      <ErpTable
        tarjetas
        head={
          vista === "programacion"
            ? ["#", "OP", "Equipo", "Prioridad", "Comprometida", "Días", "Responsable", "Acción"]
            : vista === "tiempos"
              ? ["OP", "Equipo", "Estado", "Estándar (h)", "Real (h)", "Avance", "Detalle por etapa", "Acción"]
              : ["OP", "Equipo", "Estado", "Merma", "Retrabajo", "Últimos registros", "Acción"]
        }
        empty={lista.length === 0}
        vacio={vista === "programacion" ? "No hay OP en fabricación." : "No hay órdenes de producción."}
      >
        {lista.map((o, i) => {
          const equipo = `${o.tipo_equipo} ${o.modelo} · chasis ${o.codigo_chasis}`;
          if (vista === "programacion") {
            const d = diasParaEntrega(o);
            return (
              <tr key={o.id}>
                <ErpTd>{i + 1}</ErpTd>
                <ErpTd className="font-semibold">{o.id}</ErpTd>
                <ErpTd>{equipo}</ErpTd>
                <ErpTd className={(o.prioridad ?? 2) === 1 ? "font-bold text-[#ff6a5f]" : ""}>{PRIORIDADES[o.prioridad ?? 2]}</ErpTd>
                <ErpTd>{o.fechaComprometida ? fechaPE(o.fechaComprometida) : "-"}</ErpTd>
                <ErpTd className={d !== null && d < 0 ? "font-bold text-[#ff6a5f]" : d !== null && d <= 3 ? "text-[#fbbf24]" : ""}>
                  {d === null ? "-" : d < 0 ? `${-d} atrasada` : `${d}`}
                </ErpTd>
                <ErpTd>{o.responsable ?? "-"}</ErpTd>
                <ErpTd>
                  <Button size="sm" variant="secondary" onClick={() => abrir(o, "programar")}>
                    <CalendarClock size={14} /> Programar
                  </Button>
                </ErpTd>
              </tr>
            );
          }
          if (vista === "tiempos") {
            const t = tiemposOP(o);
            const pct = t.estandar > 0 ? Math.round((t.real / t.estandar) * 100) : null;
            return (
              <tr key={o.id}>
                <ErpTd className="font-semibold">{o.id}</ErpTd>
                <ErpTd>{equipo}</ErpTd>
                <ErpTd>{o.estado.replace("_", " ")}</ErpTd>
                <ErpTd>{t.estandar || "-"}</ErpTd>
                <ErpTd>{t.real || "-"}</ErpTd>
                <ErpTd className={pct !== null && pct > 100 ? "font-bold text-[#ff6a5f]" : ""}>{pct === null ? "-" : `${pct}%`}</ErpTd>
                <ErpTd className="text-[12px]">
                  {t.filas.map((f) => `${f.etapa} ${f.real}/${f.estandar || "?"}h`).join(" · ") || "-"}
                </ErpTd>
                <ErpTd>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => abrir(o, "estandar")}>
                      Estándar
                    </Button>
                    {o.estado === "EN_FABRICACION" && (
                      <Button size="sm" onClick={() => abrir(o, "horas")}>
                        <Plus size={14} /> Horas
                      </Button>
                    )}
                  </div>
                </ErpTd>
              </tr>
            );
          }
          return (
            <tr key={o.id}>
              <ErpTd className="font-semibold">{o.id}</ErpTd>
              <ErpTd>{equipo}</ErpTd>
              <ErpTd>{o.estado.replace("_", " ")}</ErpTd>
              <ErpTd>{soles(costoIncidencias(o, "MERMA"))}</ErpTd>
              <ErpTd>{soles(costoIncidencias(o, "RETRABAJO"))}</ErpTd>
              <ErpTd className="text-[12px]">
                {(o.incidencias ?? [])
                  .slice(-3)
                  .map((x) => `${fechaPE(x.fecha)} ${x.tipo === "MERMA" ? `merma ${x.cantidad} ${x.unidad} ${x.material}` : `retrabajo ${x.horas} h`} (${x.etapa})`)
                  .join(" · ") || "-"}
              </ErpTd>
              <ErpTd>
                <Button size="sm" onClick={() => abrir(o, "incidencia")}>
                  <Plus size={14} /> Registrar
                </Button>
              </ErpTd>
            </tr>
          );
        })}
      </ErpTable>

      <Modal
        open={!!modal && !!sel}
        onClose={cerrar}
        title={`${modal === "programar" ? "Programar" : modal === "estandar" ? "Tiempo estándar" : modal === "horas" ? "Reportar horas" : "Merma o retrabajo"} · ${sel?.id ?? ""}`}
      >
        {sel && (
          <div className="space-y-3">
            <p className="text-[13px] text-plomo-500">
              {sel.tipo_equipo} {sel.modelo} · chasis {sel.codigo_chasis}
            </p>
            {modal === "programar" && (
              <>
                <Field label="Prioridad">
                  <Select
                    value={String(prog.prioridad)}
                    onChange={(e) => setProg((p) => ({ ...p, prioridad: Number(e.target.value) as 1 | 2 | 3 }))}
                    options={([1, 2, 3] as const).map((k) => ({ value: String(k), label: PRIORIDADES[k] }))}
                  />
                </Field>
                <Field label="Fecha comprometida de entrega">
                  <Input type="date" value={prog.fechaComprometida} onChange={(e) => setProg((p) => ({ ...p, fechaComprometida: e.target.value }))} />
                </Field>
                <Field label="Responsable de planta">
                  <Input value={prog.responsable} onChange={(e) => setProg((p) => ({ ...p, responsable: e.target.value }))} />
                </Field>
              </>
            )}
            {modal === "estandar" && (
              <>
                <p className="text-[12px] text-plomo-500">Horas estándar por etapa para el modelo {sel.modelo}. Las nuevas OP de este modelo las proponen solas.</p>
                <div className="grid grid-cols-2 gap-2">
                  {ETAPAS_PRODUCCION.map((e) => (
                    <Field key={e} label={e}>
                      <Input type="number" min={0} step="0.5" value={est[e] ?? ""} onChange={(ev) => setEst((x) => ({ ...x, [e]: ev.target.value }))} />
                    </Field>
                  ))}
                </div>
              </>
            )}
            {modal === "horas" && (
              <>
                <Field label="Etapa">
                  <Select value={hr.etapa} onChange={(e) => setHr((x) => ({ ...x, etapa: e.target.value }))} placeholder="Elija…" options={opcionesEtapa} />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Horas">
                    <Input type="number" min={0} max={24} step="0.5" value={hr.horas} onChange={(e) => setHr((x) => ({ ...x, horas: e.target.value }))} />
                  </Field>
                  <Field label="Fecha">
                    <Input type="date" max={hoy()} value={hr.fecha} onChange={(e) => setHr((x) => ({ ...x, fecha: e.target.value }))} />
                  </Field>
                </div>
                <Field label="Nota (opcional)">
                  <Input value={hr.nota} onChange={(e) => setHr((x) => ({ ...x, nota: e.target.value }))} placeholder="Quiénes trabajaron, máquina usada…" />
                </Field>
              </>
            )}
            {modal === "incidencia" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Tipo">
                    <Select
                      value={inc.tipo}
                      onChange={(e) => setInc((x) => ({ ...x, tipo: e.target.value as "MERMA" | "RETRABAJO" }))}
                      options={[
                        { value: "MERMA", label: "Merma (material perdido)" },
                        { value: "RETRABAJO", label: "Retrabajo (trabajo repetido)" },
                      ]}
                    />
                  </Field>
                  <Field label="Etapa">
                    <Select value={inc.etapa} onChange={(e) => setInc((x) => ({ ...x, etapa: e.target.value }))} placeholder="Elija…" options={opcionesEtapa} />
                  </Field>
                </div>
                {inc.tipo === "MERMA" ? (
                  <div className="grid grid-cols-3 gap-2">
                    <Field label="Material" className="col-span-3">
                      <Input
                        value={inc.material}
                        onChange={(e) => setInc((x) => ({ ...x, material: e.target.value }))}
                        onBlur={() => {
                          const c = costoMaterial(inc.material);
                          if (c > 0 && inc.cantidad && !inc.costo) setInc((x) => ({ ...x, costo: String(Math.round(c * Number(x.cantidad) * 100) / 100) }));
                        }}
                        placeholder="Nombre como en el stock"
                      />
                    </Field>
                    <Field label="Cantidad">
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        value={inc.cantidad}
                        onChange={(e) => {
                          const cantidad = e.target.value;
                          const c = costoMaterial(inc.material);
                          setInc((x) => ({ ...x, cantidad, ...(c > 0 ? { costo: String(Math.round(c * Number(cantidad) * 100) / 100) } : {}) }));
                        }}
                      />
                    </Field>
                    <Field label="Unidad">
                      <Input value={inc.unidad} onChange={(e) => setInc((x) => ({ ...x, unidad: e.target.value.toUpperCase() }))} />
                    </Field>
                    <Field label="Costo (S/)" hint="Último costo del stock × cantidad">
                      <Input type="number" min={0} step="0.01" value={inc.costo} onChange={(e) => setInc((x) => ({ ...x, costo: e.target.value }))} />
                    </Field>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Horas repetidas">
                      <Input type="number" min={0} step="0.5" value={inc.horas} onChange={(e) => setInc((x) => ({ ...x, horas: e.target.value }))} />
                    </Field>
                    <Field label="Costo (S/)" hint="Horas × tarifa de mano de obra">
                      <Input type="number" min={0} step="0.01" value={inc.costo} onChange={(e) => setInc((x) => ({ ...x, costo: e.target.value }))} />
                    </Field>
                  </div>
                )}
                <Field label="Qué pasó">
                  <Textarea value={inc.descripcion} onChange={(e) => setInc((x) => ({ ...x, descripcion: e.target.value }))} />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Causa (opcional)">
                    <Input value={inc.causa} onChange={(e) => setInc((x) => ({ ...x, causa: e.target.value }))} placeholder="Corte mal medido, soldadura porosa…" />
                  </Field>
                  <Field label="Fecha">
                    <Input type="date" max={hoy()} value={inc.fecha} onChange={(e) => setInc((x) => ({ ...x, fecha: e.target.value }))} />
                  </Field>
                </div>
              </>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={cerrar}>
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

export default PlanProduccion;
