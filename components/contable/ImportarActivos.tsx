"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, FileDown, FileSpreadsheet, Upload } from "lucide-react";
import { Button, Modal, cn, toast } from "@/components/ui";
import { guardarActivo, type Activo, type DatosActivo } from "@/lib/activos";
import { CABECERA_PLANTILLA, INSTRUCCIONES_PLANTILLA, filasExportacion, filasListas, leerFilasActivos, type ResultadoLectura } from "@/lib/activosExcel";
import { guardarExcel } from "@/lib/guardarArchivo";
import { hoy } from "@/lib/storage";

/** Orden de columnas de la exportación: Código, las de la plantilla, y al final las que solo informan. */
const CABECERA_EXPORTACION = ["Código", ...CABECERA_PLANTILLA, "Responsable", "Dep. mensual", "Dep. acumulada", "Valor en libros"];

/** Exporta la lista de activos (la que está en pantalla con sus filtros). Si está vacía, sale solo la cabecera: sirve de plantilla. */
export async function exportarExcelActivos(lista: Activo[]): Promise<void> {
  const XLSX = await import("xlsx");
  const libro = XLSX.utils.book_new();
  const hoja = XLSX.utils.json_to_sheet(filasExportacion(lista), { header: CABECERA_EXPORTACION });
  hoja["!cols"] = CABECERA_EXPORTACION.map((h) => ({ wch: Math.max(12, h.length + 2) }));
  XLSX.utils.book_append_sheet(libro, hoja, "Activos");
  await guardarExcel(libro, `Registro-activos-${hoy()}.xlsx`);
}

/** Plantilla vacía para llenar e importar: hoja Activos (solo cabecera), Listas y Instrucciones. */
export async function descargarPlantillaActivos(sedes: readonly string[]): Promise<void> {
  const XLSX = await import("xlsx");
  const libro = XLSX.utils.book_new();
  const hoja = XLSX.utils.aoa_to_sheet([CABECERA_PLANTILLA]);
  hoja["!cols"] = CABECERA_PLANTILLA.map((h) => ({ wch: Math.max(14, h.length + 4) }));
  XLSX.utils.book_append_sheet(libro, hoja, "Activos");
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filasListas(sedes)), "Listas");
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(INSTRUCCIONES_PLANTILLA.map((t) => [t])), "Instrucciones");
  await guardarExcel(libro, "Plantilla-importar-activos.xlsx");
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Sedes que este usuario puede elegir (en Secocha, solo la suya). */
  sedes: readonly string[];
  /** Series ya registradas, para no duplicarlas. */
  seriesExistentes: ReadonlySet<string>;
  onImportado?: (cantidad: number) => void;
}

/** Finanzas › Activos › Importar Excel: lee el archivo, valida cada fila, muestra errores y vista previa, y recién al confirmar guarda. */
export function ImportarActivos({ open, onClose, sedes, seriesExistentes, onImportado }: Props) {
  const [archivo, setArchivo] = useState("");
  const [lectura, setLectura] = useState<ResultadoLectura | null>(null);
  const [importando, setImportando] = useState(false);
  const [progreso, setProgreso] = useState(0);
  const [fallidos, setFallidos] = useState<{ fila: number; nombre: string; error: string }[]>([]);

  const reiniciar = () => {
    setArchivo("");
    setLectura(null);
    setFallidos([]);
    setProgreso(0);
  };
  const cerrar = () => {
    if (importando) return;
    reiniciar();
    onClose();
  };

  const leer = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
      const nombreHoja = wb.SheetNames.find((n) => n.trim().toLowerCase() === "activos") ?? wb.SheetNames[0];
      const filas = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[nombreHoja], { defval: "", raw: true });
      setArchivo(file.name);
      setFallidos([]);
      setLectura(leerFilasActivos(filas, sedes, seriesExistentes));
    } catch {
      toast("No se pudo leer el Excel. Use la plantilla o un archivo .xlsx.", "error");
    }
  };

  const importar = async () => {
    if (!lectura?.validos.length) return;
    setImportando(true);
    setFallidos([]);
    const malos: { fila: number; nombre: string; error: string }[] = [];
    let ok = 0;
    for (const [i, { fila, datos }] of lectura.validos.entries()) {
      try {
        guardarActivo(datos as DatosActivo);
        ok++;
      } catch (err) {
        malos.push({ fila, nombre: datos.nombre, error: err instanceof Error ? err.message : "error inesperado" });
      }
      setProgreso(i + 1);
    }
    setImportando(false);
    setFallidos(malos);
    if (ok) onImportado?.(ok);
    if (malos.length) toast(`Se importaron ${ok} activo(s); ${malos.length} fila(s) no se guardaron.`, "error");
    else {
      toast(`${ok} activo(s) importados`, "ok");
      reiniciar();
      onClose();
    }
  };

  const validos = lectura?.validos ?? [];
  const errores = lectura?.errores ?? [];

  return (
    <Modal open={open} onClose={cerrar} title="Importar activos desde Excel" wide>
      <div className="space-y-4 text-sm">
        <p className="text-plomo-600">
          Use la plantilla para llenar un activo por fila. Antes de guardar se revisa cada fila: las que tengan error se muestran aquí y no se guardan; las demás sí.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => void descargarPlantillaActivos(sedes)} disabled={importando}>
            <FileDown size={16} /> 1. Descargar plantilla
          </Button>
          <label
            className={cn(
              "inline-flex cursor-pointer items-center gap-2 rounded-lg border border-azul-900 bg-azul-900 px-4 py-2 text-[13px] font-medium text-white transition hover:brightness-110",
              importando && "pointer-events-none opacity-50"
            )}
          >
            {lectura ? <Upload size={16} /> : <FileSpreadsheet size={16} />} {lectura ? "Elegir otro archivo" : "2. Elegir archivo Excel"}
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => void leer(e)} disabled={importando} />
          </label>
          {archivo && <span className="text-xs text-plomo-500">{archivo}</span>}
        </div>

        {lectura && (
          <>
            {lectura.filasLeidas === 0 ? (
              <p className="rounded-lg border border-plomo-200 bg-plomo-50 px-3 py-2 text-plomo-700">El archivo no tiene filas con datos debajo de la cabecera.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200">
                  <CheckCircle2 size={14} /> {validos.length} fila(s) lista(s) para importar
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset",
                    errores.length ? "bg-red-50 text-vino ring-red-200" : "bg-plomo-50 text-plomo-600 ring-plomo-200"
                  )}
                >
                  <AlertTriangle size={14} /> {errores.length} fila(s) con error
                </span>
              </div>
            )}

            {errores.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50/60 p-3">
                <p className="mb-2 font-semibold text-vino">Corrija estas filas en el Excel y vuelva a subirlo:</p>
                <ul className="max-h-48 space-y-1 overflow-auto">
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
                  Vista previa ({Math.min(validos.length, 8)} de {validos.length})
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="text-left text-plomo-500">
                      <tr>
                        <th className="px-3 py-2">Fila</th>
                        <th className="px-3 py-2">Nombre</th>
                        <th className="px-3 py-2">Categoría</th>
                        <th className="px-3 py-2">Sede</th>
                        <th className="px-3 py-2">Fecha compra</th>
                        <th className="px-3 py-2 text-right">Costo (S/)</th>
                        <th className="px-3 py-2 text-right">Tasa %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {validos.slice(0, 8).map(({ fila, datos }) => (
                        <tr key={fila} className="border-t border-plomo-100">
                          <td className="px-3 py-1.5">{fila}</td>
                          <td className="px-3 py-1.5 font-medium text-fg">{datos.nombre}</td>
                          <td className="px-3 py-1.5">{datos.categoria}</td>
                          <td className="px-3 py-1.5">{datos.sede}</td>
                          <td className="px-3 py-1.5">{datos.fechaCompra}</td>
                          <td className="px-3 py-1.5 text-right">{datos.costo.toFixed(2)}</td>
                          <td className="px-3 py-1.5 text-right">{datos.tasaAnual}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {fallidos.length > 0 && (
          <div className="rounded-lg border border-red-200 bg-red-50/60 p-3 text-xs">
            <p className="mb-1 font-semibold text-vino">Estas filas no se guardaron:</p>
            {fallidos.map((f) => (
              <p key={f.fila}>
                <b>Fila {f.fila}</b> · {f.nombre}: {f.error}
              </p>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-plomo-200 pt-3">
          <Button variant="secondary" onClick={cerrar} disabled={importando}>
            Cerrar
          </Button>
          <Button onClick={() => void importar()} disabled={importando || !validos.length}>
            <Upload size={16} /> {importando ? `Importando ${progreso} de ${validos.length}…` : `Importar ${validos.length} activo(s)`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
