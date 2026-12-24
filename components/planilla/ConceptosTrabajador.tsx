"use client";

import { useState } from "react";
import { Ban, HandCoins, Pencil, Save } from "lucide-react";
import { Button, Field, Input, Modal, Select, ejecutarAsync } from "@/components/ui";
import { TIPOS_CONCEPTO, anularConcepto, crearConcepto, editarConcepto, etiquetaTipo, type Concepto, type TipoConcepto } from "@/lib/conceptos";
import { SEDES } from "@/lib/empresa";
import { fechaPE, hoy, r2, soles } from "@/lib/storage";

type Form = { id?: string; tipo: TipoConcepto; concepto: string; monto: string; fecha: string; sede: string };

/**
 * Columna BONOS Y VIÁTICOS de la planilla: registrar, editar o anular los conceptos PENDIENTES del periodo.
 * Se SUMAN al sueldo calculado por asistencia y salen en la boleta. Al pagar la planilla pasan a PAGADO.
 */
export function ConceptosTrabajador({
  trabajador,
  medioSueldo,
  periodo,
  pendientes,
  editable,
  onClose,
  onCambio,
}: {
  trabajador: { id: string; nombre: string; dni?: string; sede?: string };
  /** Gratificación propuesta (medio sueldo) para este trabajador. */
  medioSueldo: number;
  periodo: string;
  pendientes: Concepto[];
  editable: boolean;
  onClose: () => void;
  onCambio: () => void;
}) {
  const nuevo = (): Form => ({ tipo: "BONO", concepto: "", monto: "", fecha: hoy(), sede: trabajador.sede || SEDES[0] });
  const [f, setF] = useState<Form>(nuevo);
  const [guardando, setGuardando] = useState(false);
  const total = r2(pendientes.reduce((a, x) => a + x.monto, 0));

  const guardar = async () => {
    setGuardando(true);
    const datos = {
      trabajador_id: trabajador.id,
      trabajador_nombre: trabajador.nombre,
      dni: trabajador.dni || null,
      periodo,
      tipo: f.tipo,
      concepto: f.concepto,
      fecha: f.fecha,
      monto: Number(f.monto),
      sede: f.sede,
    };
    const ok = await ejecutarAsync(
      () => (f.id ? editarConcepto(f.id, datos) : crearConcepto(datos)),
      f.id ? "Concepto actualizado" : `${etiquetaTipo(f.tipo)} de ${soles(Number(f.monto) || 0)} registrado: se suma al sueldo del periodo`
    );
    setGuardando(false);
    if (ok) {
      setF(nuevo());
      onCambio();
    }
  };

  /** Al elegir Gratificación se propone el medio sueldo y el concepto del mes (se puede cambiar). */
  const cambiarTipo = (tipo: TipoConcepto) => {
    if (tipo !== "GRATIFICACION" || f.id) return setF({ ...f, tipo });
    const mes = periodo.toUpperCase().includes("DICIEMBRE") ? "Diciembre" : periodo.toUpperCase().includes("JULIO") ? "Julio" : "";
    setF({
      ...f,
      tipo,
      monto: f.monto || (medioSueldo > 0 ? String(medioSueldo) : ""),
      concepto: f.concepto || (mes ? `Gratificación de ${mes}` : "Gratificación (medio sueldo)"),
    });
  };

  const anular = async (c: Concepto) => {
    if (!confirm(`¿Anular el ${etiquetaTipo(c.tipo).toLowerCase()} de ${soles(c.monto)} del ${fechaPE(c.fecha)}? Queda registrado como anulado.`)) return;
    if (await ejecutarAsync(() => anularConcepto(c.id), "Concepto anulado")) {
      if (f.id === c.id) setF(nuevo());
      onCambio();
    }
  };

  return (
    <Modal open onClose={onClose} title={`${pendientes.length ? "Bonos y viáticos" : "Registrar bono o viático"} - ${trabajador.nombre}`}>
      <div className="space-y-4 text-sm">
        <p className="text-xs text-plomo-500">Periodo: {periodo}</p>
        {pendientes.length > 0 && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50">
            <p className="border-b border-emerald-100 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-emerald-700">Pendientes de pagar · {periodo}</p>
            {pendientes.map((c) => (
              <div key={c.id} className="flex items-center gap-2 border-b border-emerald-100 px-3 py-2 last:border-0">
                <span className="w-24 text-xs text-plomo-500">{fechaPE(c.fecha)}</span>
                <span className="flex-1 truncate">
                  <b>{etiquetaTipo(c.tipo)}</b> · {c.concepto || "Sin concepto"}
                  {c.sede ? <span className="text-xs text-plomo-500"> · {c.sede}</span> : null}
                </span>
                <b className="text-emerald-700">+ {soles(c.monto)}</b>
                {editable && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Editar"
                      onClick={() => setF({ id: c.id, tipo: c.tipo, concepto: c.concepto ?? "", monto: String(c.monto), fecha: c.fecha, sede: c.sede || trabajador.sede || SEDES[0] })}
                    >
                      <Pencil size={14} />
                    </Button>
                    <Button size="sm" variant="ghost" title="Anular" onClick={() => anular(c)}>
                      <Ban size={14} className="text-red-600" />
                    </Button>
                  </>
                )}
              </div>
            ))}
            <div className="flex items-center justify-between border-t border-emerald-200 px-3 py-2 font-bold">
              <span>Total bonos y viáticos</span>
              <span className="text-emerald-700">+ {soles(total)}</span>
            </div>
          </div>
        )}

        {editable ? (
          <>
            <p className="text-xs font-semibold uppercase tracking-wide text-plomo-500">{f.id ? "Editar concepto" : "Nuevo bono o viático"}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tipo *">
                <Select value={f.tipo} onChange={(e) => cambiarTipo(e.target.value as TipoConcepto)} options={TIPOS_CONCEPTO.map((t) => ({ value: t.value, label: t.label }))} />
              </Field>
              <Field label="Monto S/ *">
                <Input type="number" min={0} step="0.01" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} placeholder="0.00" autoFocus />
              </Field>
              <Field label="Concepto">
                <Input value={f.concepto} onChange={(e) => setF({ ...f, concepto: e.target.value })} placeholder="Ej: Bono de productividad, viáticos a Secocha" />
              </Field>
              <Field label="Fecha *">
                <Input type="date" value={f.fecha} max={hoy()} onChange={(e) => setF({ ...f, fecha: e.target.value })} />
              </Field>
              <Field label="Sede">
                <Select value={f.sede} onChange={(e) => setF({ ...f, sede: e.target.value })} options={SEDES.map((s) => ({ value: s, label: s }))} />
              </Field>
            </div>
            {f.tipo === "GRATIFICACION" && (
              <p className="text-xs text-plomo-500">Medio sueldo propuesto: {soles(medioSueldo)} (sueldo mensual / 2). Puede cambiar el monto si corresponde.</p>
            )}
            <div className="flex justify-end gap-2 border-t border-plomo-100 pt-4">
              {f.id && (
                <Button variant="ghost" onClick={() => setF(nuevo())} disabled={guardando}>
                  Cancelar edición
                </Button>
              )}
              <Button variant="secondary" onClick={onClose} disabled={guardando}>
                Cerrar
              </Button>
              <Button onClick={guardar} disabled={guardando || !(Number(f.monto) > 0)}>
                {f.id ? <Save size={16} /> : <HandCoins size={16} />} {guardando ? "Guardando…" : "Guardar"}
              </Button>
            </div>
          </>
        ) : (
          <p className="rounded-lg bg-plomo-50 px-3 py-2 text-plomo-600">Solo lectura: esta planilla ya se pagó o su usuario no puede registrar bonos y viáticos.</p>
        )}
      </div>
    </Modal>
  );
}
