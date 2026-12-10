"use client";

import { useState } from "react";
import { Archive, CheckCircle2, Lock } from "lucide-react";
import { Button, Modal, ejecutarAsync } from "@/components/ui";
import { SelectorCaja } from "@/components/SelectorCaja";
import { CAJA_POR_DEFECTO, errorCaja } from "@/lib/cajas";
import { cerrarPlanilla, guardarCajaPlanilla, type FilaCierre } from "@/lib/historial";
import { asientoPlanilla } from "@/lib/contable";
import { getSesion } from "@/lib/auth";
import { fechaPE, r2, soles } from "@/lib/storage";

/**
 * Botón "Pagar planilla" (cierra la semana) de la pestaña principal.
 * Pide confirmación, guarda una COPIA de la planilla que se ve en pantalla y marca como DESCONTADOS
 * los adelantos que se descuentan, con el id de la planilla (todo o nada).
 */
export function CerrarSemana({
  periodo,
  clave,
  filas,
  rango,
  yaCerrado,
  onCerrado,
}: {
  periodo: string;
  clave?: string; // clave en el historial (planilla: el periodo; RH: "periodo · RH")
  filas: FilaCierre[];
  rango?: { desde: string; hasta: string };
  yaCerrado: boolean;
  onCerrado?: (id: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [caja, setCaja] = useState(CAJA_POR_DEFECTO);
  const bruto = r2(filas.reduce((a, f) => a + f.bruto, 0));
  const descuento = r2(filas.reduce((a, f) => a + f.descuento_afp, 0));
  const neto = r2(filas.reduce((a, f) => a + f.neto, 0));
  const horas = r2(filas.reduce((a, f) => a + f.horas, 0));
  const adelantos = r2(filas.reduce((a, f) => a + f.adelantos, 0));
  // Bonos y viáticos que suman al neto (cada fila: total_pagar = neto + bonos - adelantos)
  const conceptos = r2(filas.reduce((a, f) => a + (f.conceptos ?? 0), 0));
  const nConceptos = filas.reduce((a, f) => a + (f.concepto_ids?.length ?? 0), 0);
  const nAdelantos = filas.reduce((a, f) => a + f.adelanto_ids.length, 0);
  const totalPagar = r2(filas.reduce((a, f) => a + f.total_pagar, 0));
  const sinAsistencia = filas.filter((f) => f.dias === 0).length;

  if (yaCerrado)
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700" title="Este periodo ya está guardado en el historial">
        <CheckCircle2 size={16} /> Semana cerrada
      </span>
    );

  const guardar = async () => {
    setGuardando(true);
    let id = "";
    const ok = await ejecutarAsync(async () => {
      id = await cerrarPlanilla(clave ?? periodo, filas, rango);
      await guardarCajaPlanilla(id, caja);
      // Contable: DEBE 62 Remuneraciones / HABER 10 Caja (+ AFP/ONP y adelantos descontados)
      asientoPlanilla({ id, periodo: clave ?? periodo, bruto: r2(bruto + conceptos), descuento, adelantos, pagado: totalPagar }, getSesion()?.usuario ?? "planilla");
    }, `Planilla ${periodo} pagada desde ${caja} y guardada en el historial${nAdelantos ? ` · ${nAdelantos} adelanto(s) descontado(s)` : ""}${nConceptos ? ` · ${nConceptos} bono(s) o viático(s) pagado(s)` : ""}`);
    setGuardando(false);
    if (ok) {
      setAbierto(false);
      onCerrado?.(id);
    }
  };

  return (
    <>
      <Button variant="secondary" onClick={() => setAbierto(true)} disabled={filas.length === 0} title="Cierra la semana: guarda la planilla en el historial y descuenta los adelantos">
        <Archive size={16} /> Pagar planilla
      </Button>

      <Modal open={abierto} onClose={() => !guardando && setAbierto(false)} title="Pagar planilla y cerrar semana">
        <div className="space-y-4 text-sm">
          <p className="text-plomo-600">
            Se guardará una copia permanente de la planilla <b className="text-fg">{periodo}</b> tal como se ve ahora. Después no se podrá modificar ni borrar, aunque
            cambie la asistencia o los trabajadores.
          </p>
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-plomo-200 bg-plomo-50 p-3">
            <span className="text-plomo-500">Trabajadores</span>
            <b className="text-right">{filas.length}</b>
            <span className="text-plomo-500">Total horas</span>
            <b className="text-right">{horas.toLocaleString("es-PE", { maximumFractionDigits: 2 })}</b>
            <span className="text-plomo-500">Total bruto</span>
            <b className="text-right">{soles(bruto)}</b>
            <span className="text-plomo-500">Descuentos</span>
            <b className="text-right text-red-600">- {soles(descuento)}</b>
            <span className="text-plomo-500">Neto</span>
            <b className="text-right">{soles(neto)}</b>
            {conceptos !== 0 && (
              <>
                <span className="text-plomo-500">Bonos y viáticos ({nConceptos})</span>
                <b className="text-right text-emerald-700">+ {soles(conceptos)}</b>
              </>
            )}
            <span className="text-plomo-500">Adelantos descontados ({nAdelantos})</span>
            <b className="text-right text-red-600">- {soles(adelantos)}</b>
            <span className="font-semibold text-fg">Total a pagar</span>
            <b className="text-right text-fg">{soles(totalPagar)}</b>
            {rango?.desde && (
              <>
                <span className="text-plomo-500">Asistencia</span>
                <span className="text-right">
                  {fechaPE(rango.desde)} al {fechaPE(rango.hasta)}
                </span>
              </>
            )}
          </div>
          <SelectorCaja value={caja} onChange={setCaja} />
          {nConceptos > 0 && (
            <p className="text-xs text-plomo-600">
              Los {nConceptos} bono(s) o viático(s) pendientes pasan a <b>PAGADO</b> y salen en la boleta.
            </p>
          )}
          {nAdelantos > 0 && (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
              Los {nAdelantos} adelanto(s) descontado(s) pasan a <b>DESCONTADO</b> y quedan vinculados a esta planilla.
            </p>
          )}
          {sinAsistencia > 0 && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
              {sinAsistencia} trabajador(es) activo(s) sin asistencia: se guardan con 0 días y S/ 0.00.
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-plomo-100 pt-4">
            <Button variant="secondary" onClick={() => setAbierto(false)} disabled={guardando}>
              Cancelar
            </Button>
            <Button variant="warning" onClick={guardar} disabled={guardando || !!errorCaja(caja)}>
              <Lock size={16} /> {guardando ? "Guardando…" : "Pagar y cerrar semana"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
