"use client";
import { useMemo } from "react";
import type { Competidor, Equipo, ProductoCompetencia } from "@prisma/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/erp-comercial/ui/card";
import { Badge } from "@/components/erp-comercial/ui/badge";
import { soles } from "@/lib/erp-comercial/utils";

type Comp = Competidor & { productos: (ProductoCompetencia & { equipo: Equipo })[] };

/** Margen mínimo que se recomienda respetar sobre el costo base (sugerencia, no se aplica sola). */
export const MARGEN_MINIMO = 0.15;
/** Diferencia con el competidor más barato a partir de la cual se recomienda revisar el precio. */
export const UMBRAL_ALERTA = 0.1;

export interface FilaAnalisis {
  equipoId: string;
  codigo: string;
  nombre: string;
  precioLista: number;
  costoBase: number;
  margen: number;
  competidores: number;
  minCompetidor: number | null;
  promedioCompetidor: number | null;
  brechaMin: number | null;
  sugerido: number | null;
  recomendacion: string;
}

/** Calcula, por equipo, la posición de precio frente a la competencia. Función pura y testeable. */
export function analizarPrecios(equipos: Equipo[], competidores: Comp[]): FilaAnalisis[] {
  return equipos.map((e) => {
    const rivales = competidores.flatMap((c) => c.productos.filter((p) => p.equipoId === e.id).map((p) => p.precio));
    const margen = e.precioLista > 0 ? (e.precioLista - e.costoBase) / e.precioLista : 0;
    const minC = rivales.length ? Math.min(...rivales) : null;
    const promC = rivales.length ? rivales.reduce((s, p) => s + p, 0) / rivales.length : null;
    const brecha = minC !== null && minC > 0 ? (e.precioLista - minC) / minC : null;
    const piso = e.costoBase * (1 + MARGEN_MINIMO);
    const sugerido = minC !== null ? Math.max(Math.min(e.precioLista, promC ?? e.precioLista), piso) : null;
    let recomendacion = "Sin competidores cargados para comparar.";
    if (minC !== null && brecha !== null) {
      if (margen < MARGEN_MINIMO) recomendacion = "Margen bajo: el precio está cerca del costo. Revisar costo antes de bajar precio.";
      else if (brecha > UMBRAL_ALERTA) recomendacion = `Estás ${(brecha * 100).toFixed(1)}% arriba del competidor más barato. Revisar precio o argumentar valor.`;
      else if (brecha < -UMBRAL_ALERTA) recomendacion = `Estás ${(-brecha * 100).toFixed(1)}% debajo del más barato. Hay margen para subir precio.`;
      else recomendacion = "Precio alineado con la competencia.";
    }
    return {
      equipoId: e.id, codigo: e.codigo, nombre: e.nombre, precioLista: e.precioLista, costoBase: e.costoBase,
      margen, competidores: rivales.length, minCompetidor: minC, promedioCompetidor: promC, brechaMin: brecha, sugerido, recomendacion,
    };
  });
}

/** Resumen por competidor: en cuántos equipos comparables es más barato que nosotros. */
export function resumenCompetidores(equipos: Equipo[], competidores: Comp[]) {
  return competidores.map((c) => {
    const comparables = c.productos.filter((p) => equipos.some((e) => e.id === p.equipoId));
    const masBarato = comparables.filter((p) => {
      const e = equipos.find((x) => x.id === p.equipoId);
      return e ? p.precio < e.precioLista : false;
    }).length;
    return { id: c.id, nombre: c.nombre, comparables: comparables.length, masBarato, productos: c.productos.length };
  });
}

export function AnalisisPrecios({ competidores, equipos }: { competidores: Comp[]; equipos: Equipo[] }) {
  const filas = useMemo(() => analizarPrecios(equipos, competidores), [equipos, competidores]);
  const resumen = useMemo(() => resumenCompetidores(equipos, competidores), [equipos, competidores]);
  const alertas = filas.filter((f) => f.brechaMin !== null && f.brechaMin > UMBRAL_ALERTA).length;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardHeader><CardDescription>Equipos comparables</CardDescription><CardTitle>{filas.filter((f) => f.competidores > 0).length}</CardTitle></CardHeader></Card>
        <Card><CardHeader><CardDescription>Equipos con precio alto</CardDescription><CardTitle>{alertas}</CardTitle></CardHeader></Card>
        <Card><CardHeader><CardDescription>Competidores registrados</CardDescription><CardTitle>{competidores.length}</CardTitle></CardHeader></Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Posición de precio por equipo</CardTitle>
          <CardDescription>Sugerido = promedio de competidores, sin bajar del costo + {MARGEN_MINIMO * 100}%. Es una referencia, no se aplica sola.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="py-2">Equipo</th><th>Nuestro precio</th><th>Costo</th><th>Margen</th><th>Competidor más barato</th><th>Brecha</th><th>Sugerido</th><th>Recomendación</th></tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.equipoId} className="border-t">
                  <td className="py-2"><div className="font-medium">{f.nombre}</div><div className="text-xs text-muted-foreground">{f.codigo}</div></td>
                  <td>{soles(f.precioLista)}</td>
                  <td>{soles(f.costoBase)}</td>
                  <td>{(f.margen * 100).toFixed(1)}%</td>
                  <td>{f.minCompetidor !== null ? soles(f.minCompetidor) : "—"}</td>
                  <td>{f.brechaMin !== null ? <Badge variant={f.brechaMin > UMBRAL_ALERTA ? "danger" : "outline"}>{(f.brechaMin * 100).toFixed(1)}%</Badge> : "—"}</td>
                  <td>{f.sugerido !== null ? soles(f.sugerido) : "—"}</td>
                  <td className="max-w-xs text-xs">{f.recomendacion}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Competidores</CardTitle><CardDescription>En cuántos equipos comparables es más barato que nosotros.</CardDescription></CardHeader>
        <CardContent className="grid gap-2 md:grid-cols-2">
          {resumen.map((r) => (
            <div key={r.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
              <span className="font-medium">{r.nombre}</span>
              <span className="text-muted-foreground">{r.comparables} comparables · más barato en {r.masBarato}</span>
            </div>
          ))}
          {resumen.length === 0 && <p className="text-sm text-muted-foreground">Registra competidores para ver el resumen.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
