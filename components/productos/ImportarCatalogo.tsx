"use client";

// Catálogo › Importar Excel (Secocha, Williams 2026-12-14): cada fila crea el producto en el catálogo con la ficha
// de Secocha (si no existe) y su cantidad entra al almacén de Secocha como INGRESO en el kardex.

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, FileDown, FileSpreadsheet, Upload } from "lucide-react";
import { Button, Field, Input, Modal, Textarea, cn, toast } from "@/components/ui";
import { sedeDeFicha } from "@/components/productos/AltaSede";
import { ALMACENES } from "@/lib/empresa";
import { CABECERA_PLANTILLA, EJEMPLOS_PLANTILLA, INSTRUCCIONES_PLANTILLA, leerFilasCatalogo, type FilaCatalogo } from "@/lib/catalogoExcel";
import { guardarExcel } from "@/lib/guardarArchivo";
import { buscarProducto, crearProducto, recargarCatalogo, sugerirCategoriaVigente, useCatalogo } from "@/lib/productos";
import { KEYS, hoy, ingresarCatalogoImportado, useStore } from "@/lib/storage";
import type { MovimientoKardex, StockItem } from "@/lib/types";

/** Almacén donde entra lo importado (en modo Secocha, escribir() fija igualmente el almacén de la sede). */
const ALMACEN_SECOCHA = ALMACENES.find((a) => /secocha/i.test(a)) ?? "Sucursal Secocha";

/** Plantilla de ejemplo: hoja Catalogo (cabecera + 3 filas de ejemplo), Categorías y Unidades, e Instrucciones. */
export async function descargarPlantillaCatalogo(categorias: string[]): Promise<void> {
  const XLSX = await import("xlsx");
  const libro = XLSX.utils.book_new();
  const hoja = XLSX.utils.aoa_to_sheet([[...CABECERA_PLANTILLA], ...EJEMPLOS_PLANTILLA]);
  hoja["!cols"] = CABECERA_PLANTILLA.map((h, i) => ({ wch: i === 0 ? 34 : i === 11 ? 36 : Math.max(12, h.length + 2) }));
  XLSX.utils.book_append_sheet(libro, hoja, "Catalogo");
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([["Categorías del catálogo"], ...categorias.map((c) => [c])]), "Categorias");
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(INSTRUCCIONES_PLANTILLA.map((t) => [t])), "Instrucciones");
  await guardarExcel(libro, "Plantilla-catalogo-almacen-Secocha.xlsx");
}

type Resultado = { creados: number; existentes: number; ingresados: number; fallidos: { fila: number; nombre: string; error: string }[]; errorStock?: string };

export function ImportarCatalogo({ onClose }: { onClose: () => void }) {
  const { categorias } = useCatalogo();
  // Stock y kardex cargados antes de ingresar (el kardex también evita importar dos veces el mismo archivo)
  const kardex = useStore<MovimientoKardex[]>(KEYS.KARDEX, []);
  useStore<StockItem[]>(KEYS.STOCK, []);
  const [archivo, setArchivo] = useState("");
  const [filas, setFilas] = useState<Record<string, unknown>[] | null>(null);
  const [defectos, setDefectos] = useState({ fecha: hoy(), factura: "", motivo: "" });
  const [forzar, setForzar] = useState(false);
  const [importando, setImportando] = useState(false);
  const [progreso, setProgreso] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const lectura = useMemo(() => (filas ? leerFilasCatalogo(filas, defectos, hoy()) : null), [filas, defectos]);
  const validos = lectura?.validos ?? [];
  const errores = lectura?.errores ?? [];
  const documento = `CATALOGO ${archivo}`;
  const yaIngresado = !!archivo && kardex.some((k) => k.tipo_movimiento === "INGRESO" && k.documento === documento);

  const cerrar = () => !importando && onClose();

  const leer = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const hoja = wb.SheetNames.find((n) => /cat[aá]logo/i.test(n)) ?? wb.SheetNames[0];
      setFilas(XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[hoja], { defval: "", raw: true }));
      setArchivo(file.name);
      setResultado(null);
    } catch {
      toast("No se pudo leer el Excel. Use la plantilla o un archivo .xlsx.", "error");
    }
  };

  const importar = async () => {
    if (!validos.length || yaIngresado) return;
    setImportando(true);
    setResultado(null);
    const r: Resultado = { creados: 0, existentes: 0, ingresados: 0, fallidos: [] };
    const alAlmacen: { nombre: string; unidad: string; cantidad: number; precioCompraConIgv: number }[] = [];
    const sedeId = sedeDeFicha();
    for (const [i, f] of validos.entries()) {
      const item = (nombre: string, unidad: string) => alAlmacen.push({ nombre, unidad, cantidad: f.cantidad, precioCompraConIgv: f.alta.precioCompra });
      const existente = buscarProducto(f.nombre);
      if (existente) {
        r.existentes++;
        item(existente.nombre_normalizado, existente.unidad);
      } else {
        try {
          const res = await crearProducto(datosDe(f), { alta: f.alta, sedeId, forzar, recargar: false });
          if (res.ok) {
            r.creados++;
            item(res.producto.nombre_normalizado, res.producto.unidad);
          } else if (res.error === "PRODUCTO_YA_EXISTE" && res.sugerencia?.nombre_normalizado) {
            r.existentes++;
            item(res.sugerencia.nombre_normalizado, f.unidad);
          } else r.fallidos.push({ fila: f.fila, nombre: f.nombre, error: res.mensaje });
        } catch (e) {
          r.fallidos.push({ fila: f.fila, nombre: f.nombre, error: e instanceof Error ? e.message : "error inesperado" });
        }
      }
      setProgreso(i + 1);
    }
    // El catálogo se relee una vez y recién entonces el stock reconoce los productos nuevos
    await recargarCatalogo();
    try {
      r.ingresados = ingresarCatalogoImportado(ALMACEN_SECOCHA, alAlmacen, documento);
    } catch (e) {
      r.errorStock = e instanceof Error ? e.message : "No se pudo registrar el stock.";
    }
    setImportando(false);
    setResultado(r);
    if (r.fallidos.length || r.errorStock) toast("Importación con observaciones: revise el detalle.", "error");
    else {
      toast(`${r.creados} producto(s) creados · ${r.ingresados} ingresado(s) al almacén`, "ok");
      onClose();
    }
  };

  return (
    <Modal open onClose={cerrar} title="Importar catálogo desde Excel · Almacén Secocha" wide>
      <div className="space-y-4 text-sm">
        <p className="text-plomo-600">
          Un producto por fila. Si el producto no existe se crea en el catálogo con su ficha (precios, factura y motivo); si ya existe no se duplica. La cantidad de cada fila entra al
          stock de <b>{ALMACEN_SECOCHA}</b> y queda en el kardex como ingreso.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => void descargarPlantillaCatalogo(categorias.filter((c) => c.activo !== false).map((c) => c.nombre))} disabled={importando}>
            <FileDown size={16} /> 1. Descargar plantilla
          </Button>
          <label
            className={cn(
              "inline-flex cursor-pointer items-center gap-2 rounded-lg border border-azul-900 bg-azul-900 px-4 py-2 text-[13px] font-medium text-white transition hover:brightness-110",
              importando && "pointer-events-none opacity-50",
            )}
          >
            {filas ? <Upload size={16} /> : <FileSpreadsheet size={16} />} {filas ? "Elegir otro archivo" : "2. Elegir archivo Excel"}
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => void leer(e)} disabled={importando} />
          </label>
          {archivo && <span className="text-xs text-plomo-500">{archivo}</span>}
        </div>

        <div className="grid gap-3 rounded-lg border border-plomo-200 p-3 md:grid-cols-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-plomo-500 md:col-span-4">Para las celdas vacías del Excel</p>
          <Field label="Fecha de creación">
            <Input type="date" value={defectos.fecha} max={hoy()} onChange={(e) => setDefectos({ ...defectos, fecha: e.target.value })} disabled={importando} />
          </Field>
          <Field label="N° factura de compra">
            <Input value={defectos.factura} onChange={(e) => setDefectos({ ...defectos, factura: e.target.value })} placeholder="F001-00012345" disabled={importando} />
          </Field>
          <Field label="Motivo de creación" className="md:col-span-2">
            <Textarea value={defectos.motivo} onChange={(e) => setDefectos({ ...defectos, motivo: e.target.value })} placeholder="Ej. Inventario inicial del almacén de Secocha" disabled={importando} />
          </Field>
          <label className="flex items-center gap-2 text-xs text-fg-2 md:col-span-4">
            <input type="checkbox" checked={forzar} onChange={(e) => setForzar(e.target.checked)} disabled={importando} />
            Crear aunque el nombre se parezca más de 80 % a otro producto del catálogo (si no, esa fila se omite y se avisa)
          </label>
        </div>

        {lectura && (
          <>
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200">
                <CheckCircle2 size={14} /> {validos.length} fila(s) lista(s)
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset",
                  errores.length ? "bg-red-50 text-vino ring-red-200" : "bg-plomo-50 text-plomo-600 ring-plomo-200",
                )}
              >
                <AlertTriangle size={14} /> {errores.length} fila(s) con error
              </span>
            </div>

            {yaIngresado && (
              <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-700">
                El archivo “{archivo}” ya ingresó al almacén: importarlo de nuevo duplicaría el stock. Si es otro ingreso, cambie el nombre del archivo.
              </p>
            )}

            {errores.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50/60 p-3">
                <p className="mb-2 font-semibold text-vino">Estas filas no se importan (corríjalas en el Excel o complete los valores de arriba):</p>
                <ul className="max-h-40 space-y-1 overflow-auto">
                  {errores.slice(0, 50).map((e) => (
                    <li key={`${e.fila}-${e.error}`} className="text-xs text-fg">
                      <b>Fila {e.fila}</b> · {e.nombre}: <span className="text-vino">{e.error}</span>
                    </li>
                  ))}
                </ul>
                {errores.length > 50 && <p className="mt-1 text-xs text-plomo-500">…y {errores.length - 50} más.</p>}
              </div>
            )}

            {validos.length > 0 && (
              <div className="rounded-lg border border-plomo-200">
                <p className="border-b border-plomo-200 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-plomo-500">
                  Vista previa ({Math.min(validos.length, 50)} de {validos.length})
                </p>
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-xs">
                    <thead className="text-left text-plomo-500">
                      <tr>
                        <th className="px-3 py-2">Fila</th>
                        <th className="px-3 py-2">Producto</th>
                        <th className="px-3 py-2">En catálogo</th>
                        <th className="px-3 py-2">Unidad</th>
                        <th className="px-3 py-2 text-right">Cantidad</th>
                        <th className="px-3 py-2 text-right">P. compra</th>
                        <th className="px-3 py-2 text-right">P. venta</th>
                        <th className="px-3 py-2">Factura</th>
                      </tr>
                    </thead>
                    <tbody>
                      {validos.slice(0, 50).map((f) => {
                        const p = buscarProducto(f.nombre);
                        return (
                          <tr key={f.fila} className="border-t border-plomo-100">
                            <td className="px-3 py-1.5">{f.fila}</td>
                            <td className="px-3 py-1.5 font-medium text-fg">{f.nombre}</td>
                            <td className="px-3 py-1.5">{p ? <span className="text-plomo-600">Ya existe · {p.sku}</span> : <span className="font-semibold text-emerald-700">Nuevo</span>}</td>
                            <td className="px-3 py-1.5">{p?.unidad ?? f.unidad}</td>
                            <td className="px-3 py-1.5 text-right">{f.cantidad}</td>
                            <td className="px-3 py-1.5 text-right">{f.alta.precioCompra.toFixed(2)}</td>
                            <td className="px-3 py-1.5 text-right">{f.alta.precioVenta.toFixed(2)}</td>
                            <td className="px-3 py-1.5">{f.alta.factura}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {resultado && (
          <div className="rounded-lg border border-plomo-200 p-3 text-xs">
            <p className="font-semibold text-fg">
              {resultado.creados} producto(s) creados · {resultado.existentes} ya existían · {resultado.ingresados} ingresado(s) al almacén
            </p>
            {resultado.errorStock && <p className="mt-1 text-vino">Stock no registrado: {resultado.errorStock}</p>}
            {resultado.fallidos.length > 0 && (
              <div className="mt-2">
                <p className="mb-1 font-semibold text-vino">Estas filas no se crearon (tampoco entraron al almacén):</p>
                {resultado.fallidos.map((f) => (
                  <p key={f.fila}>
                    <b>Fila {f.fila}</b> · {f.nombre}: {f.error}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-plomo-200 pt-3">
          <Button variant="secondary" onClick={cerrar} disabled={importando}>
            Cerrar
          </Button>
          <Button onClick={() => void importar()} disabled={importando || !validos.length || yaIngresado || !!resultado}>
            <Upload size={16} /> {importando ? `Importando ${progreso} de ${validos.length}…` : `Importar ${validos.length} producto(s) al almacén`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

const datosDe = (f: FilaCatalogo) => ({
  nombre: f.nombre,
  unidad: f.unidad,
  marca: f.marca,
  categoria: f.categoria || sugerirCategoriaVigente(f.nombre) || "",
  descripcion: f.descripcion,
});
