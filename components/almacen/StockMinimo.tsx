"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ClipboardList, Search } from "lucide-react";
import { ErpStatsCard, ErpTable, ErpTd } from "@/components/erp";
import { Button, Input, Select, ejecutar } from "@/components/ui";
import { KEYS, bajoMinimo, fijarStockMinimo, uid, useStore } from "@/lib/storage";
import { irA } from "@/lib/navegacion";
import { sedeNormalizada } from "@/lib/constantes";
import type { ItemReq, StockItem } from "@/lib/types";

// Logística › Ingresos y stock › Stock mínimo y alertas (fase 3, Williams 2026-12-07).
// Cada producto puede tener su mínimo por sede. Al llegar a él aparece aquí y en la campana, y con un botón se arma
// el requerimiento con lo que falta para volver al doble del mínimo. Solo guarda el mínimo: no cambia cantidades.

/** sessionStorage: productos que el REQ de Almacén carga al abrir (lo lee app/(dashboard)/dashboard/almacen). */
export const CLAVE_PREFILL_REQ = "erp:prefill-req";

/** Cuánto pedir: hasta el doble del mínimo (cubre el consumo mientras llega la compra). */
const aPedir = (s: StockItem) => Math.max(1, Math.ceil((s.minimo ?? 0) * 2 - s.cantidad));

export function StockMinimo() {
  const stock = useStore<StockItem[]>(KEYS.STOCK, []);
  const [q, setQ] = useState("");
  const [sede, setSede] = useState("");
  const [solo, setSolo] = useState<"bajo" | "con" | "todos">("bajo");
  const [borrador, setBorrador] = useState<Record<string, string>>({});

  const sedes = useMemo(() => Array.from(new Set(stock.map((s) => sedeNormalizada(s.sede)))).sort(), [stock]);
  const bajos = stock.filter(bajoMinimo);
  const conMinimo = stock.filter((s) => (s.minimo ?? 0) > 0);
  const lista = useMemo(() => {
    const t = q.trim().toUpperCase();
    return stock
      .filter((s) => (solo === "bajo" ? bajoMinimo(s) : solo === "con" ? (s.minimo ?? 0) > 0 : true))
      .filter((s) => (!sede || sedeNormalizada(s.sede) === sede) && (!t || s.nombre.includes(t)))
      .sort((a, b) => Number(bajoMinimo(b)) - Number(bajoMinimo(a)) || a.nombre.localeCompare(b.nombre))
      .slice(0, 400);
  }, [stock, q, sede, solo]);

  const guardar = (s: StockItem) => {
    const v = borrador[s.id];
    if (v === undefined || v === String(s.minimo ?? "")) return;
    if (ejecutar(() => fijarStockMinimo(s.id, v === "" ? 0 : Number(v)), v === "" || Number(v) === 0 ? `Mínimo quitado a ${s.nombre}` : `Mínimo de ${s.nombre}: ${v}`))
      setBorrador((b) => {
        const n = { ...b };
        delete n[s.id];
        return n;
      });
  };

  const generarReq = () => {
    const elegidos = bajos.filter((s) => !sede || sedeNormalizada(s.sede) === sede);
    if (!elegidos.length) return;
    const items: ItemReq[] = elegidos.map((s) => ({ id: uid(), nombre: s.nombre, cantidad: aPedir(s), unidad: s.unidad, marca: "", caracteristica: "", ...(s.productoId ? { productoId: s.productoId, sku: s.sku } : {}) }));
    sessionStorage.setItem(
      CLAVE_PREFILL_REQ,
      JSON.stringify({ itemsIniciales: items, motivoInicial: `Reposición de stock mínimo${sede ? ` · ${sede}` : ""} (${items.length} producto(s))` })
    );
    irA("/dashboard/almacen?tab=nuevo");
  };

  return (
    <div className="w-full space-y-4 text-white">
      <header className="rounded-xl border border-white/[0.08] glass-card px-5 py-4">
        <h1 className="text-2xl font-bold uppercase">Stock mínimo y alertas</h1>
        <p className="text-[13px] text-[#9CA3AF]">
          Defina el mínimo de cada producto por almacén. Cuando el saldo llega al mínimo, avisa en la campana y puede armar el requerimiento de reposición con un clic
          (pide hasta el doble del mínimo).
        </p>
      </header>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ErpStatsCard icono={<AlertTriangle size={18} />} titulo="En o bajo el mínimo" valor={String(bajos.length)} alerta={bajos.length > 0} />
        <ErpStatsCard icono={<ClipboardList size={18} />} titulo="Productos con mínimo" valor={String(conMinimo.length)} />
        <ErpStatsCard icono={<Search size={18} />} titulo="Productos en stock" valor={String(stock.length)} />
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="w-64">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto…" />
        </div>
        <div className="w-56">
          <Select value={sede} onChange={(e) => setSede(e.target.value)} placeholder="Todos los almacenes" options={sedes.map((s) => ({ value: s, label: s }))} />
        </div>
        <div className="w-56">
          <Select
            value={solo}
            onChange={(e) => setSolo(e.target.value as typeof solo)}
            options={[
              { value: "bajo", label: "Solo en o bajo el mínimo" },
              { value: "con", label: "Con mínimo definido" },
              { value: "todos", label: "Todos (para fijar mínimos)" },
            ]}
          />
        </div>
        <Button onClick={generarReq} disabled={!bajos.some((s) => !sede || sedeNormalizada(s.sede) === sede)}>
          <ClipboardList size={14} /> Generar requerimiento de reposición
        </Button>
      </div>

      <ErpTable
        tarjetas
        head={["Producto", "Almacén", "Saldo", "Mínimo", "Estado", "A pedir"]}
        empty={lista.length === 0}
        vacio={solo === "bajo" ? "Ningún producto está en su mínimo." : "No hay productos para mostrar."}
      >
        {lista.map((s) => {
          const bajo = bajoMinimo(s);
          return (
            <tr key={s.id}>
              <ErpTd className="font-semibold">{s.nombre}</ErpTd>
              <ErpTd>{sedeNormalizada(s.sede)}</ErpTd>
              <ErpTd className={bajo ? "font-semibold text-[#ff6a5f]" : ""}>
                {s.cantidad} {s.unidad}
              </ErpTd>
              <ErpTd>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  className="w-24"
                  value={borrador[s.id] ?? (s.minimo !== undefined ? String(s.minimo) : "")}
                  placeholder="—"
                  onChange={(e) => setBorrador((b) => ({ ...b, [s.id]: e.target.value }))}
                  onBlur={() => guardar(s)}
                  onKeyDown={(e) => e.key === "Enter" && guardar(s)}
                />
              </ErpTd>
              <ErpTd className={bajo ? "font-semibold text-[#ff6a5f]" : "text-[#9CA3AF]"}>{bajo ? "Reponer" : (s.minimo ?? 0) > 0 ? "OK" : "Sin mínimo"}</ErpTd>
              <ErpTd>{bajo ? `${aPedir(s)} ${s.unidad}` : "-"}</ErpTd>
            </tr>
          );
        })}
      </ErpTable>
    </div>
  );
}

export default StockMinimo;
