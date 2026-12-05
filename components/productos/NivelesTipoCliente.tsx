"use client";

// VENTAS › PRECIOS DE VENTA · precios por tipo de cliente (pedido de Williams 2026-12-05).
// Cada producto o equipo tiene un precio con IGV por tipo de cliente. Si un tipo no tiene precio propio,
// la Nota de pedido y el Comprobante usan el precio general. Los nombres de los tipos son editables.
// Además: el costo de compra de referencia (Finanzas, sin IGV) se muestra aparte del precio de venta.

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button, Field, Input, Modal, cn, ejecutarAsync } from "@/components/ui";
import {
  guardarNivelPrecio,
  guardarTipoCliente,
  puedeEditarPrecios,
  quitarNivelPrecio,
  precioParaTipo,
  usePreciosVenta,
  type PrecioVenta,
} from "@/lib/preciosVenta";
import { soles } from "@/lib/storage";

/** Precio de compra de referencia (sin IGV) por producto del catálogo: lo calcula la base desde Compras. */
export function useCompraReferencia(): Map<string, number> {
  const [mapa, setMapa] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let vivo = true;
    createClient()
      .rpc("pc_precios_compra_catalogo")
      .then(({ data, error }) => {
        if (error || !vivo) return;
        const m = new Map<string, number>();
        ((data ?? []) as { producto_id: string; precio_compra_sin_igv: number | null }[]).forEach((r) => {
          if (r.precio_compra_sin_igv !== null && r.precio_compra_sin_igv !== undefined) m.set(String(r.producto_id), Number(r.precio_compra_sin_igv));
        });
        setMapa(m);
      });
    return () => {
      vivo = false;
    };
  }, []);
  return mapa;
}

/** Celda con los precios por tipo de cliente de un producto o equipo. */
export function NivelesCelda({ p, editar }: { p: PrecioVenta; editar: boolean }) {
  const { tipos, niveles } = usePreciosVenta();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const activos = tipos.filter((t) => t.activo);

  if (activos.length === 0) return <span className="text-[11px] text-plomo-500">Sin tipos de cliente (correr SQL 20270112)</span>;

  return (
    <div className="flex flex-col gap-1">
      {activos.map((t) => {
        const propio = niveles.find((n) => n.precio_id === p.id && n.tipo_codigo === t.codigo);
        const valor = precioParaTipo({ niveles }, p, t.codigo);
        return (
          <label key={t.codigo} className="flex items-center justify-between gap-2 text-[12px]">
            <span className="text-plomo-600">{t.nombre}</span>
            <span className="flex items-center gap-1">
              <input
                type="number"
                min={0}
                step="0.01"
                disabled={!editar || ocupado === t.codigo}
                defaultValue={propio ? propio.precio : ""}
                placeholder={String(p.precio)}
                key={`${t.codigo}-${valor}`}
                aria-label={`Precio ${t.nombre}`}
                className={cn("w-24 rounded border border-plomo-300 bg-transparent px-1.5 py-0.5 text-right", !propio && "text-plomo-500")}
                onBlur={async (e) => {
                  const nuevo = e.target.value === "" ? 0 : Number(e.target.value);
                  if (nuevo === (propio?.precio ?? 0)) return;
                  setOcupado(t.codigo);
                  await ejecutarAsync(async () => {
                    if (nuevo > 0) await guardarNivelPrecio(p.id, t.codigo, nuevo);
                    else await quitarNivelPrecio(p.id, t.codigo);
                  }, nuevo > 0 ? "Precio guardado" : "Precio quitado: usa el precio general");
                  setOcupado(null);
                }}
              />
            </span>
          </label>
        );
      })}
      <span className="text-[10px] text-plomo-500">Vacío = usa el precio general {soles(p.precio)}</span>
    </div>
  );
}

/** Botón y ventana para cambiar los nombres de los tipos de cliente. */
export function EditarTiposCliente() {
  const { tipos } = usePreciosVenta();
  const editar = puedeEditarPrecios();
  const [abierto, setAbierto] = useState(false);
  const [nuevo, setNuevo] = useState("");
  const [nombres, setNombres] = useState<Record<string, string>>({});

  useEffect(() => {
    setNombres(Object.fromEntries(tipos.map((t) => [t.codigo, t.nombre])));
  }, [tipos]);

  const guardar = async (codigo: string) => {
    const n = (nombres[codigo] ?? "").trim();
    if (n.length < 2) return;
    await ejecutarAsync(() => guardarTipoCliente(codigo, n, true), "Nombre guardado");
  };
  const agregar = async () => {
    const n = nuevo.trim();
    if (n.length < 2) return;
    const codigo = n
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_|_$/g, "");
    await ejecutarAsync(() => guardarTipoCliente(codigo, n, true), "Tipo de cliente agregado");
    setNuevo("");
  };

  return (
    <>
      <Button variant="secondary" onClick={() => setAbierto(true)}>
        Tipos de cliente
      </Button>
      <Modal open={abierto} onClose={() => setAbierto(false)} title="Tipos de cliente para precios de venta">
        <div className="space-y-4">
          <p className="text-[13px] text-plomo-600">Los nombres se pueden cambiar. Un tipo desactivado no aparece en las fichas de cliente, pero sus precios quedan guardados.</p>
          {tipos.map((t) => (
            <div key={t.codigo} className="flex items-end gap-2">
              <Field label={`Código ${t.codigo}`} className="flex-1">
                <Input value={nombres[t.codigo] ?? ""} onChange={(e) => setNombres({ ...nombres, [t.codigo]: e.target.value })} disabled={!editar} />
              </Field>
              <Button variant="secondary" onClick={() => void guardar(t.codigo)} disabled={!editar}>
                Guardar
              </Button>
            </div>
          ))}
          <div className="flex items-end gap-2 border-t border-plomo-200 pt-3">
            <Field label="Nuevo tipo de cliente" className="flex-1">
              <Input value={nuevo} onChange={(e) => setNuevo(e.target.value)} placeholder="Ej. Contratista" disabled={!editar} />
            </Field>
            <Button onClick={() => void agregar()} disabled={!editar || nuevo.trim().length < 2}>
              Agregar
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
