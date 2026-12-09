"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, FileDown, FileSpreadsheet, Upload } from "lucide-react";
import { Button, Modal, cn, toast } from "@/components/ui";
import { CABECERA_CLIENTES, FILA_EJEMPLO, INSTRUCCIONES_CLIENTES, leerFilasClientes, type FilaClienteErronea, type ResultadoClientes } from "@/lib/clientesExcel";
import { getClientes, guardarImportacionClientes } from "@/lib/ventas";
import { guardarExcel } from "@/lib/guardarArchivo";
import { sedeActualId } from "@/lib/sedes";
import { enSucursal } from "@/lib/storage";

/** Plantilla vacía para llenar e importar: hoja Clientes (solo cabecera) e Instrucciones. */
export async function descargarPlantillaClientes(): Promise<void> {
  const XLSX = await import("xlsx");
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([CABECERA_CLIENTES, FILA_EJEMPLO]), "Clientes");
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(INSTRUCCIONES_CLIENTES.map((t) => [t])), "Instrucciones");
  await guardarExcel(libro, "Plantilla-importar-clientes.xlsx");
}

interface Props {
  open: boolean;
  onClose: () => void;
  onImportado?: () => void;
}

/** Comercial · Base de clientes › Importar Excel: lee el archivo, valida cada fila, muestra errores y vista previa; recién al confirmar guarda. */
export function ImportarClientes({ open, onClose, onImportado }: Props) {
  const [archivo, setArchivo] = useState("");
  const [lectura, setLectura] = useState<ResultadoClientes | null>(null);
  const [importando, setImportando] = useState(false);
  const [resumen, setResumen] = useState<{ creados: number; completados: number } | null>(null);

  // En Secocha cada cliente importado queda marcado con su sede (la base es compartida, ver lib/storage)
  const sedeId = enSucursal() ? sedeActualId() || undefined : undefined;

  const reiniciar = () => {
    setArchivo("");
    setLectura(null);
    setResumen(null);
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
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const nombreHoja = wb.SheetNames.find((n) => n.trim().toLowerCase() === "clientes") ?? wb.SheetNames[0];
      const filas = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[nombreHoja], { defval: "", raw: false });
      setArchivo(file.name);
      setResumen(null);
      setLectura(leerFilasClientes(filas, getClientes(), sedeId));
    } catch {
      toast("No se pudo leer el Excel. Use la plantilla o un archivo .xlsx.", "error");
    }
  };

  const importar = () => {
    if (!lectura?.validos.length) return;
    setImportando(true);
    try {
      const r = guardarImportacionClientes(lectura.validos);
      setResumen(r);
      toast(`Clientes: ${r.creados} nuevo(s), ${r.completados} completado(s) con datos vacíos`, "ok");
      onImportado?.();
      reiniciar();
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : "No se pudo importar.", "error");
    } finally {
      setImportando(false);
    }
  };

  const validos = lectura?.validos ?? [];
  const errores: FilaClienteErronea[] = lectura?.errores ?? [];
  const existentes = validos.filter((v) => v.existente).length;

  return (
    <Modal open={open} onClose={cerrar} title="Importar clientes desde Excel" wide>
      <div className="space-y-4 text-sm">
        <p className="text-plomo-600">
          Use la plantilla para llenar un cliente por fila. Cada fila se revisa antes de guardar: las que tengan error se muestran aquí y no se guardan; las demás sí. Nada de lo ya registrado se borra ni se cambia.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => void descargarPlantillaClientes()} disabled={importando}>
            <FileDown size={16} /> 1. Descargar plantilla
          </Button>
          <label
            className={cn(
              "inline-flex cursor-pointer items-center gap-2 rounded-lg border border-azul-900 bg-azul-900 px-4 py-2 text-[13px] font-medium text-white transition hover:brightness-110",
              importando && "pointer-events-none opacity-50",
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
                  <CheckCircle2 size={14} /> {validos.length - existentes} cliente(s) nuevo(s)
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-plomo-50 px-3 py-1 text-xs font-semibold text-plomo-600 ring-1 ring-inset ring-plomo-200">
                  {existentes} ya registrado(s): solo se completan sus campos vacíos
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
                        <th className="px-3 py-2">Documento</th>
                        <th className="px-3 py-2">Razón social / Nombres</th>
                        <th className="px-3 py-2">Labor minera</th>
                        <th className="px-3 py-2">Clasificación</th>
                        <th className="px-3 py-2">Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {validos.slice(0, 8).map(({ fila, cliente, existente }) => (
                        <tr key={fila} className="border-t border-plomo-100">
                          <td className="px-3 py-1.5">{fila}</td>
                          <td className="px-3 py-1.5">
                            {cliente.tipoDoc} {cliente.numDoc}
                          </td>
                          <td className="px-3 py-1.5 font-medium text-fg">{cliente.razonSocial}</td>
                          <td className="px-3 py-1.5">{cliente.laborMinera}</td>
                          <td className="px-3 py-1.5">{cliente.clasificacion}</td>
                          <td className="px-3 py-1.5">{existente ? "Ya existe" : "Nuevo"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {resumen && <p className="text-xs text-plomo-600">Última importación: {resumen.creados} nuevo(s), {resumen.completados} completado(s).</p>}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-plomo-200 pt-3">
          <Button variant="secondary" onClick={cerrar} disabled={importando}>
            Cerrar
          </Button>
          <Button onClick={importar} disabled={importando || !validos.length}>
            <Upload size={16} /> {importando ? "Importando…" : `Importar ${validos.length} cliente(s)`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
