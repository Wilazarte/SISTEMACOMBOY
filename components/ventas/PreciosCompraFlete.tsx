"use client";

import { useEffect, useMemo, useState } from "react";
import { Package, Search, Truck } from "lucide-react";
import { ErpStatsCard, ErpTable, ErpTd } from "@/components/erp";
import { Input } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { fechaPE, soles } from "@/lib/storage";

// Comercial › Precios de compra con flete (Williams, 2026-12-07): "Área comercial debe tener acceso a precios de compra
// de cada producto; ese precio debe estar incluido con su flete de transporte". Lee la función precios_compra_comercial()
// (SQL 20270114 + 20270116): último precio de compra sin IGV + flete prorrateado de la guía de transporte = costo puesto
// en Arequipa. No muestra proveedor, N° de compra ni pagos (eso es de Logística y Finanzas). Solo lectura.

interface FilaPrecio {
  producto_id: string | null;
  nombre: string;
  unidad: string | null;
  fecha: string | null;
  precio_unit: number;
  flete_unit: number;
  costo_puesto: number;
  costo_puesto_igv: number;
  compras: number;
}

export function PreciosCompraFlete() {
  const [filas, setFilas] = useState<FilaPrecio[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [q, setQ] = useState("");

  useEffect(() => {
    let vivo = true;
    createClient()
      .rpc("precios_compra_comercial")
      .then(({ data, error: e }) => {
        if (!vivo) return;
        if (e) setError(e.code === "42883" || e.code === "PGRST202" ? "Falta correr en Supabase los SQL 20270114 y 20270116 (precios de compra con flete)." : e.message);
        else setFilas((data ?? []) as FilaPrecio[]);
        setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, []);

  const lista = useMemo(() => {
    const t = q.trim().toUpperCase();
    return t ? filas.filter((f) => f.nombre.toUpperCase().includes(t)) : filas;
  }, [filas, q]);
  const conFlete = filas.filter((f) => Number(f.flete_unit) > 0).length;

  return (
    <div className="w-full space-y-4 text-white">
      <header className="rounded-xl border border-white/[0.08] glass-card px-5 py-4">
        <h1 className="text-2xl font-bold uppercase">Precios de compra con flete</h1>
        <p className="text-[13px] text-[#9CA3AF]">
          Último precio de compra de cada producto, con el flete de transporte incluido (costo puesto en Arequipa). Úselo como piso para cotizar.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <ErpStatsCard icono={<Package size={18} />} titulo="Productos con precio de compra" valor={String(filas.length)} />
        <ErpStatsCard icono={<Truck size={18} />} titulo="Con flete de fuera de Arequipa" valor={String(conFlete)} />
      </div>

      <div className="relative max-w-md">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-plomo-500" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto…" className="pl-9" />
      </div>

      {error ? (
        <p className="rounded-lg border border-[#fbbf24]/40 bg-[#fbbf24]/10 px-4 py-3 text-[13px] text-[#fbbf24]">{error}</p>
      ) : (
        <ErpTable
          tarjetas
          head={["Producto", "Unidad", "Última compra", "Precio sin IGV", "Flete por unidad", "Costo puesto sin IGV", "Costo puesto con IGV", "N° compras"]}
          empty={!cargando && lista.length === 0}
          vacio={cargando ? "Cargando…" : "No hay precios de compra para mostrar."}
        >
          {lista.map((f) => (
            <tr key={f.producto_id ?? f.nombre}>
              <ErpTd className="font-semibold">{f.nombre}</ErpTd>
              <ErpTd>{f.unidad ?? "-"}</ErpTd>
              <ErpTd>{f.fecha ? fechaPE(f.fecha) : "-"}</ErpTd>
              <ErpTd>{soles(Number(f.precio_unit))}</ErpTd>
              <ErpTd className={Number(f.flete_unit) > 0 ? "text-[#fbbf24]" : ""}>{Number(f.flete_unit) > 0 ? soles(Number(f.flete_unit)) : "-"}</ErpTd>
              <ErpTd className="font-semibold">{soles(Number(f.costo_puesto))}</ErpTd>
              <ErpTd className="font-semibold">{soles(Number(f.costo_puesto_igv))}</ErpTd>
              <ErpTd>{f.compras}</ErpTd>
            </tr>
          ))}
        </ErpTable>
      )}
    </div>
  );
}

export default PreciosCompraFlete;
