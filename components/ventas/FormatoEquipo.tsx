"use client";

import { Input } from "@/components/ui";
import { equipoVacio } from "@/lib/equipoDoc";
import type { DatosEquipo } from "@/lib/types";

const CAMPOS: { campo: keyof DatosEquipo; etiqueta: string; ejemplo: string; ancho: string }[] = [
  { campo: "nombre", etiqueta: "Nombre del equipo", ejemplo: "REMOLCADOR DE CARRO MINERO ECO MINE 3000", ancho: "md:col-span-2" },
  { campo: "color", etiqueta: "Color", ejemplo: "AZUL", ancho: "" },
  { campo: "motor", etiqueta: "Motor / Marca", ejemplo: "300/RONCO", ancho: "" },
  { campo: "serie", etiqueta: "Número de serie", ejemplo: "WH174MN-2 29462712", ancho: "" },
  { campo: "capacidad", etiqueta: "Capacidad", ejemplo: "4TN", ancho: "" },
];

/** Botón para activar o quitar el formato equipo de una línea (Nota de Pedido / guía). */
export function BotonFormatoEquipo({ equipo, onChange }: { equipo?: DatosEquipo; onChange: (e: DatosEquipo | undefined) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(equipo ? undefined : equipoVacio())}
      className="mt-0.5 text-[11px] font-semibold text-blue-700 hover:underline"
    >
      {equipo ? "Quitar formato equipo" : "+ Formato equipo"}
    </button>
  );
}

/** Campos del formato equipo: nombre, color, motor/marca, N° de serie y capacidad. */
export function CamposFormatoEquipo({ equipo, onChange }: { equipo: DatosEquipo; onChange: (e: DatosEquipo) => void }) {
  return (
    <div className="grid grid-cols-1 gap-2 rounded-lg border border-blue-100 bg-blue-50/40 p-3 md:grid-cols-5">
      {CAMPOS.map((c) => (
        <label key={c.campo} className={`block text-[11px] font-semibold uppercase tracking-wide text-plomo-600 ${c.ancho}`}>
          {c.etiqueta}
          <Input
            value={equipo[c.campo]}
            placeholder={c.ejemplo}
            onChange={(e) => onChange({ ...equipo, [c.campo]: e.target.value })}
            className="mt-1 normal-case tracking-normal"
            aria-label={c.etiqueta}
          />
        </label>
      ))}
    </div>
  );
}
