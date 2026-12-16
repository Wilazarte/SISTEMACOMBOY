import { cn } from "@/lib/erp-comercial/utils";
import { estadoLabel, listo, terminado } from "@/lib/erp-comercial/tramites";

export function EstadoTramite({ tipo, estado, className }: { tipo: string; estado: string; className?: string }) {
  const tono = estado === "OBSERVADO" ? "border-amber-500/40 bg-amber-500/15 text-amber-800" : listo(estado) ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-800" : terminado(estado) ? "border-slate-400/40 bg-slate-400/15 text-slate-700" : "border-blue-500/40 bg-blue-500/15 text-blue-800";
  return <span className={cn("inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold", tono, className)}>{estadoLabel(tipo, estado)}</span>;
}
