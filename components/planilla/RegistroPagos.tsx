"use client";

import { useState } from "react";
import { FileDown, FileSpreadsheet, Search } from "lucide-react";
import { Button, Input, toast } from "@/components/ui";
import { guardarExcel } from "@/lib/guardarArchivo";
import { registroPagos } from "@/lib/historial";
import { pdfRegistroPagos } from "@/lib/pdf";

const hoyIso = () => new Date().toISOString().slice(0, 10);

/** Registro de pagos de planilla: descarga Excel o PDF filtrado por nombre o DNI y por periodo. */
export function RegistroPagos() {
  const [nombre, setNombre] = useState("");
  const [periodo, setPeriodo] = useState("");
  const [cargando, setCargando] = useState(false);

  const filtrosTxt = () => [nombre.trim() && `Trabajador: "${nombre.trim()}"`, periodo.trim() && `Periodo: "${periodo.trim()}"`].filter(Boolean).join(" · ");

  const obtener = async () => {
    setCargando(true);
    try {
      const filas = await registroPagos({ nombre, periodo });
      if (!filas.length) {
        toast("No hay pagos con esos filtros", "error");
        return null;
      }
      return filas;
    } catch (err) {
      toast(err instanceof Error ? err.message : "No se pudo leer el registro de pagos", "error");
      return null;
    } finally {
      setCargando(false);
    }
  };

  const excel = async () => {
    const filas = await obtener();
    if (!filas) return;
    const XLSX = await import("xlsx");
    const libro = XLSX.utils.book_new();
    const hoja = XLSX.utils.json_to_sheet(
      filas.map((f) => ({
        Periodo: f.periodo,
        "Fecha de cierre": f.fecha_cierre,
        "N°": f.trabajador_id,
        Trabajador: f.nombre,
        DNI: f.dni,
        Puesto: f.cargo,
        "Tipo de sueldo": f.tipo_sueldo,
        Pensión: f.pension,
        Días: f.dias,
        Horas: f.horas,
        "Bruto (S/)": f.bruto,
        "AFP/ONP (S/)": f.descuento_afp,
        "Neto (S/)": f.neto,
        "Bonos y viáticos (S/)": f.conceptos,
        "Adelantos (S/)": f.adelantos,
        "Total pagado (S/)": f.total_pagar,
      }))
    );
    hoja["!cols"] = [{ wch: 26 }, { wch: 14 }, { wch: 6 }, { wch: 36 }, { wch: 12 }, { wch: 22 }, { wch: 14 }, { wch: 16 }, { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(libro, hoja, "Pagos");
    await guardarExcel(libro, `Registro-pagos-${hoyIso()}.xlsx`);
  };

  const pdf = async () => {
    const filas = await obtener();
    if (!filas) return;
    pdfRegistroPagos({ filas, filtros: filtrosTxt() });
  };

  return (
    <div className="rounded-xl border border-plomo-200 bg-surface p-3 shadow-sm" data-registro-pagos>
      <p className="mb-2 text-sm font-semibold text-fg">Registro de pagos</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-plomo-400" />
          <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre o DNI del trabajador…" className="h-9 pl-9" />
        </div>
        <Input value={periodo} onChange={(e) => setPeriodo(e.target.value)} placeholder="Periodo (ej: ABRIL 2026, SEMANA 14)…" className="h-9 min-w-[220px] flex-1" />
        <Button variant="secondary" onClick={excel} disabled={cargando} data-registro-pagos="excel" title="Descargar los pagos filtrados en Excel">
          <FileSpreadsheet size={16} /> Excel
        </Button>
        <Button variant="secondary" onClick={pdf} disabled={cargando} data-registro-pagos="pdf" title="Descargar los pagos filtrados en PDF A4">
          <FileDown size={16} /> PDF
        </Button>
      </div>
      <p className="mt-2 text-xs text-plomo-500">Sin filtros descarga todos los pagos guardados. Los filtros se combinan.</p>
    </div>
  );
}
