"use client";

// Ficha obligatoria para crear un producto en SECOCHA (Williams 2026-12-08): en Secocha cualquier usuario crea
// productos sin pedir permiso, pero deja fecha, precio de compra, precio de venta, motivo y factura de compra.
// La usan el modal "Crear producto nuevo" (ProductoInput) y Catálogo › Nuevo producto.

import { useEffect, useState } from "react";
import { Card, CardHeader, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { enSucursal, getVistaSede, hoy, subirComprobanteGasto } from "@/lib/storage";
import { altaSedeVacia, validarAltaSede, type AltaSede } from "@/lib/productos-modelos";
import { getSucursalActual } from "@/lib/sucursalActual";
import { EstadoRuc } from "@/components/EstadoRuc";

/** ¿Las pantallas trabajan para Secocha? Ahí el alta de productos va con ficha y sin permiso de catálogo. */
export const altaConFicha = (): boolean => enSucursal();

/** Sede de la ficha: la de Secocha cuando SOPORTE trabaja en modo Secocha (la base fija la suya a los usuarios de sede). */
export const sedeDeFicha = (): string | undefined => {
  const v = getVistaSede();
  return v?.modo === "sucursal" ? v.propia : undefined;
};

export function useAltaSede() {
  const [alta, setAlta] = useState<AltaSede>(() => altaSedeVacia(hoy()));
  const error = validarAltaSede(alta, hoy());
  return { alta, setAlta, error };
}

const num = (v: string) => {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

export function CamposAltaSede({ alta, setAlta, className }: { alta: AltaSede; setAlta: (a: AltaSede) => void; className?: string }) {
  const [subiendo, setSubiendo] = useState(false);
  const [errArchivo, setErrArchivo] = useState("");
  const set = (k: keyof AltaSede) => (e: { target: { value: string } }) => setAlta({ ...alta, [k]: e.target.value });
  const margen = alta.precioCompra > 0 && alta.precioVenta > 0 ? ((alta.precioVenta - alta.precioCompra) / alta.precioCompra) * 100 : null;

  const subir = async (archivo: File | null) => {
    setErrArchivo("");
    if (!archivo) return setAlta({ ...alta, adjuntoRef: undefined, adjuntoNombre: undefined });
    setSubiendo(true);
    try {
      const { ref } = await subirComprobanteGasto(archivo);
      setAlta({ ...alta, adjuntoRef: ref, adjuntoNombre: archivo.name });
    } catch (e) {
      setErrArchivo(e instanceof Error ? e.message : "No se pudo subir el archivo.");
    } finally {
      setSubiendo(false);
    }
  };

  return (
    <div className={className}>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-plomo-500">Ficha de creación (Secocha) · todos los campos con * son obligatorios</p>
      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
        <Field label="Fecha de creación *">
          <Input type="date" value={alta.fecha} max={hoy()} onChange={set("fecha")} />
        </Field>
        <Field label="Moneda">
          <Select value={alta.moneda} onChange={set("moneda")} options={[{ value: "PEN", label: "Soles (S/)" }, { value: "USD", label: "Dólares ($)" }]} />
        </Field>
        <Field label="Precio de compra unit. (con IGV) *">
          <Input type="number" min="0" step="0.01" value={alta.precioCompra || ""} onChange={(e) => setAlta({ ...alta, precioCompra: num(e.target.value) })} />
        </Field>
        <Field label="Precio de venta unit. (con IGV) *" hint={margen !== null ? `Margen sobre compra: ${margen.toFixed(1)} %` : undefined}>
          <Input type="number" min="0" step="0.01" value={alta.precioVenta || ""} onChange={(e) => setAlta({ ...alta, precioVenta: num(e.target.value) })} />
        </Field>
        <Field label="N° factura de compra *">
          <Input value={alta.factura} onChange={set("factura")} placeholder="F001-00012345" />
        </Field>
        <Field label="RUC del proveedor">
          <Input value={alta.proveedorRuc ?? ""} onChange={set("proveedorRuc")} inputMode="numeric" maxLength={11} />
          <EstadoRuc ruc={alta.proveedorRuc} onValidado={(r) => setAlta({ ...alta, proveedor: r.razon_social })} />
        </Field>
        <Field label="Proveedor" className="md:col-span-2">
          <Input value={alta.proveedor ?? ""} onChange={set("proveedor")} />
        </Field>
        <Field label="Motivo de creación *" className="sm:col-span-2 md:col-span-3">
          <Textarea value={alta.motivo} onChange={set("motivo")} placeholder="Por qué se crea este producto (venta pedida por cliente, reposición, nuevo proveedor…)" />
        </Field>
        <Field label="Factura (PDF o foto)" hint={subiendo ? "Subiendo…" : alta.adjuntoNombre ? `Adjunto: ${alta.adjuntoNombre}` : errArchivo || undefined}>
          <input type="file" accept="application/pdf,image/*" className="text-xs" onChange={(e) => void subir(e.target.files?.[0] ?? null)} />
        </Field>
      </div>
    </div>
  );
}

export interface FilaAltaSede {
  id: string;
  sede_nombre: string | null;
  sku: string | null;
  nombre: string;
  unidad: string | null;
  fecha: string;
  moneda: string;
  precio_compra: number;
  precio_venta: number;
  motivo: string;
  factura: string;
  proveedor_ruc: string | null;
  proveedor: string | null;
  adjunto_nombre: string | null;
  creado_por_nombre: string | null;
  creado_en: string;
}

/** Fichas de creación de productos: Secocha ve las suyas; Arequipa (central) y SOPORTE ven todas (RLS). */
export function ListaAltasSede() {
  const [filas, setFilas] = useState<FilaAltaSede[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    void createClient()
      .from("productos_altas_sede")
      .select("*")
      .order("creado_en", { ascending: false })
      .limit(500)
      .then(({ data, error: e }) => {
        if (e) setError(e.code === "42P01" || e.code === "PGRST205" ? "Falta correr en Supabase el SQL 20270127_secocha_productos_puente_chat.sql." : e.message);
        else setFilas((data ?? []) as FilaAltaSede[]);
      });
  }, []);
  const m = (moneda: string, v: number) => `${moneda === "USD" ? "$" : "S/"} ${Number(v).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <Card>
      <CardHeader title="Fichas de creación de productos" subtitle={`Productos creados en ${getSucursalActual().nombre} con fecha, precios, motivo y factura de compra. No se editan ni se borran.`} />
      {error && <p className="px-5 py-3 text-sm text-amber-700">{error}</p>}
      <Table head={["Fecha", "Sede", "Producto", "P. compra", "P. venta", "Factura", "Proveedor", "Motivo", "Creado por"]} empty={!error && filas.length === 0}>
        {filas.map((f) => (
          <tr key={f.id}>
            <Td>{f.fecha}</Td>
            <Td>{f.sede_nombre ?? "-"}</Td>
            <Td>
              <span className="font-semibold">{f.nombre}</span>
              <span className="block text-[11px] text-plomo-500">{[f.sku, f.unidad].filter(Boolean).join(" · ")}</span>
            </Td>
            <Td className="text-right">{m(f.moneda, f.precio_compra)}</Td>
            <Td className="text-right">{m(f.moneda, f.precio_venta)}</Td>
            <Td>
              {f.factura}
              {f.adjunto_nombre && <span className="block text-[11px] text-plomo-500">Adjunto: {f.adjunto_nombre}</span>}
            </Td>
            <Td>{[f.proveedor_ruc, f.proveedor].filter(Boolean).join(" · ") || "-"}</Td>
            <Td className="max-w-xs whitespace-normal text-xs">{f.motivo}</Td>
            <Td>
              {f.creado_por_nombre ?? "-"}
              <span className="block text-[11px] text-plomo-500">{new Date(f.creado_en).toLocaleString("es-PE")}</span>
            </Td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}
