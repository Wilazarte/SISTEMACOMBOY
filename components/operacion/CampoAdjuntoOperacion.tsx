"use client";

import { useState } from "react";
import { Field } from "@/components/ui";
import { subirAdjuntoOperacion } from "@/lib/storage";
import type { AdjuntoOperacion } from "@/lib/types";

/**
 * Voucher o constancia de la operación bancaria (pagos y cobros). Se sube al elegir el archivo.
 * `obligatorio`: el monto supera S/ 2,000 o US$ 500 (lib/operacion.ts).
 */
export function CampoAdjuntoOperacion({
  value,
  onChange,
  obligatorio,
  className,
}: {
  value?: AdjuntoOperacion;
  onChange: (a: AdjuntoOperacion | undefined) => void;
  obligatorio: boolean;
  className?: string;
}) {
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState("");

  const subir = async (file: File | undefined) => {
    if (!file) return;
    setSubiendo(true);
    setError("");
    try {
      onChange(await subirAdjuntoOperacion(file));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubiendo(false);
    }
  };

  return (
    <Field label={obligatorio ? "Voucher / constancia bancaria *" : "Voucher / constancia bancaria"} className={className} hint={error || (obligatorio ? "Obligatorio: el monto supera el tope de bancarización." : "JPG, PNG o PDF, máx. 5 MB.")}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="file"
          accept="image/jpeg,image/png,application/pdf"
          disabled={subiendo}
          onChange={(e) => subir(e.target.files?.[0])}
          className="text-sm"
        />
        {subiendo && <span className="text-sm">Subiendo…</span>}
        {value && !subiendo && (
          <span className="flex items-center gap-2 text-sm">
            {value.nombre}
            <button type="button" className="underline" onClick={() => onChange(undefined)}>
              Quitar
            </button>
          </span>
        )}
      </div>
    </Field>
  );
}
