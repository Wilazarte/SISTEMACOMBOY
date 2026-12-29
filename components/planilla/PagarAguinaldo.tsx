"use client";

import { useMemo } from "react";
import { Gift } from "lucide-react";
import { PagarSemanaFiltrada } from "@/components/planilla/PagarSemanaFiltrada";
import type { Concepto } from "@/lib/conceptos";
import type { FilaCierre } from "@/lib/historial";
import { hoy, r2, soles } from "@/lib/storage";

/**
 * Aguinaldo (gratificación) pagado APARTE de la planilla del periodo: lista los aguinaldos PENDIENTES del periodo
 * y los paga con su propia boleta en el historial y su EGRESO en Tesorería. Cada trabajador sale con su monto.
 */
export function PagarAguinaldo({
  periodo,
  conceptos,
  puedeEditar,
  onPagado,
}: {
  periodo: string;
  conceptos: Concepto[];
  puedeEditar: boolean;
  onPagado: () => void;
}) {
  const pendientes = useMemo(
    () => conceptos.filter((c) => c.estado === "PENDIENTE" && c.tipo === "AGUINALDO" && c.periodo === periodo),
    [conceptos, periodo]
  );

  const filas = useMemo<FilaCierre[]>(() => {
    const porTrabajador = new Map<string, Concepto[]>();
    for (const c of pendientes) porTrabajador.set(c.trabajador_id, [...(porTrabajador.get(c.trabajador_id) ?? []), c]);
    return [...porTrabajador.entries()].map(([id, lista]) => {
      const monto = r2(lista.reduce((s, c) => s + c.monto, 0));
      return {
        trabajador_id: id,
        nombre: lista[0].trabajador_nombre,
        dni: lista[0].dni,
        cargo: null,
        fecha_ingreso: null,
        tipo_sueldo: null,
        pension: null,
        afp_porcentaje: 0,
        sueldo: 0,
        dias: 0,
        horas: 0,
        tardanzas: 0,
        valor_hora: 0,
        bruto: 0,
        descuento_afp: 0,
        neto: 0,
        adelantos: 0,
        conceptos: monto,
        total_pagar: monto,
        origen: "AGUINALDO",
        adelanto_ids: [],
        concepto_ids: lista.map((c) => c.id),
      };
    });
  }, [pendientes]);

  const total = r2(filas.reduce((s, f) => s + f.total_pagar, 0));

  if (!periodo) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-sm text-amber-900">
        <p className="flex items-center gap-2 font-semibold">
          <Gift size={16} aria-hidden="true" /> Aguinaldo: escriba el periodo (ej. MENSUAL - DICIEMBRE 2026) para ver y pagar los aguinaldos.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-semibold text-amber-900">
          <Gift size={16} aria-hidden="true" /> Aguinaldo pendiente · {periodo} · {filas.length} trabajador(es) · {soles(total)}
        </p>
        {puedeEditar && (
          <PagarSemanaFiltrada
            periodo={`AGUINALDO · ${periodo}`}
            grupo={`GRATIFICACION ${hoy()}`}
            etiqueta="Aguinaldo"
            filas={filas}
            rango={{ desde: hoy(), hasta: hoy() }}
            yaPagado={false}
            onPagado={onPagado}
            boton="🎁 Pagar aguinaldo"
          />
        )}
      </div>
      {!pendientes.length && (
        <p className="text-amber-900/80">No hay aguinaldos pendientes en {periodo}. Regístrelos en Bonos y viáticos con el tipo "Aguinaldo (gratificación)".</p>
      )}
      <ul className="grid gap-1 sm:grid-cols-2">
        {filas.map((f) => (
          <li key={f.trabajador_id} className="flex justify-between gap-2 rounded-lg bg-white/70 px-3 py-1.5">
            <span className="truncate">{f.nombre}</span>
            <b>{soles(f.total_pagar)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
