"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/erp-comercial/ui/button";
import { Input } from "@/components/erp-comercial/ui/input";

const CAMPOS_NUMERICOS: { clave: string; label: string }[] = [
  { clave: "diasSinContactoProspecto", label: "Días sin contacto para alertar en el pipeline" },
  { clave: "diasPostVenta", label: "Días después de la venta para el mensaje de post venta" },
  { clave: "diasAvisoMantenimiento", label: "Días antes del mantenimiento para avisar" },
];
const CAMPOS_BOOLEANOS: { clave: string; label: string }[] = [
  { clave: "autoEnviarMantenimiento", label: "Enviar aviso de mantenimiento automáticamente" },
  { clave: "autoEnviarPostVenta", label: "Enviar post venta automáticamente" },
  { clave: "autoEnviarSeguimiento", label: "Enviar seguimiento automáticamente" },
];

export function ConfiguracionForm({ inicial }: { inicial: Record<string, string> }) {
  const [valores, setValores] = useState<Record<string, string>>(inicial);
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    setGuardando(true);
    const payload: Record<string, unknown> = {};
    for (const c of CAMPOS_NUMERICOS) payload[c.clave] = valores[c.clave];
    for (const c of CAMPOS_BOOLEANOS) payload[c.clave] = valores[c.clave] === "true";
    const res = await fetch("/erp/api/configuracion", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    setGuardando(false);
    if (res.ok) toast.success("Configuración guardada");
    else toast.error((await res.json().catch(() => null))?.error ?? "No se pudo guardar");
  }

  return (
    <div className="max-w-2xl space-y-4 rounded-md border bg-card p-5 text-foreground">
      {CAMPOS_NUMERICOS.map((c) => (
        <label key={c.clave} className="block text-sm">
          <span className="mb-1 block text-muted-foreground">{c.label}</span>
          <Input
            type="number"
            min={0}
            max={365}
            className="w-32"
            value={valores[c.clave] ?? ""}
            onChange={(e) => setValores({ ...valores, [c.clave]: e.target.value })}
          />
        </label>
      ))}
      {CAMPOS_BOOLEANOS.map((c) => (
        <label key={c.clave} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[#5D6B6B]"
            checked={valores[c.clave] === "true"}
            onChange={(e) => setValores({ ...valores, [c.clave]: e.target.checked ? "true" : "false" })}
          />
          {c.label}
        </label>
      ))}
      <Button onClick={guardar} disabled={guardando}>
        {guardando ? "Guardando…" : "Guardar"}
      </Button>
    </div>
  );
}
