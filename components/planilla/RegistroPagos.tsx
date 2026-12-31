"use client";

import { useMemo, useState } from "react";
import { Eraser, FileDown, FileSpreadsheet, Search } from "lucide-react";
import { Button, Input, Select, toast } from "@/components/ui";
import { guardarExcel } from "@/lib/guardarArchivo";
import { registroPagos, type FiltroRegistroPagos } from "@/lib/historial";
import { pdfRegistroPagos } from "@/lib/pdf";
import { getTrabajadores } from "@/lib/storage";

const hoyIso = () => new Date().toISOString().slice(0, 10);
const VACIO: Required<Omit<FiltroRegistroPagos, "regimen">> & { regimen: "" } = { nombre: "", periodo: "", desde: "", hasta: "", trabajadorId: "", regimen: "", area: "" };

/**
 * Registro de pagos de planilla. Filtra por trabajador (o nombre/DNI), periodo, rango de fechas de cierre,
 * tipo de contrato (planilla o RH) y área. Sin filtros descarga todos los pagos. Excel o PDF.
 */
export function RegistroPagos() {
  const [f, setF] = useState(VACIO);
  const [cargando, setCargando] = useState(false);
  const trabajadores = useMemo(() => getTrabajadores().sort((a, b) => a.nombre.localeCompare(b.nombre, "es")), []);
  const areas = useMemo(() => Array.from(new Set(trabajadores.map((t) => (t.areaTrabajo ?? "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, "es")), [trabajadores]);
  const set = (k: keyof typeof VACIO) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const filtrosTxt = () => {
    const t = trabajadores.find((x) => x.id === f.trabajadorId);
    return [
      t && `Trabajador: ${t.nombre}`,
      f.nombre.trim() && `Nombre o DNI: "${f.nombre.trim()}"`,
      f.periodo.trim() && `Periodo: "${f.periodo.trim()}"`,
      (f.desde || f.hasta) && `Fechas: ${f.desde || "inicio"} al ${f.hasta || "hoy"}`,
      f.regimen && `Contrato: ${f.regimen === "RH" ? "RH" : "Planilla (AFP/ONP)"}`,
      f.area && `Área: ${f.area}`,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const obtener = async () => {
    if (f.desde && f.hasta && f.desde > f.hasta) {
      toast("La fecha 'desde' no puede ser posterior a 'hasta'", "error");
      return null;
    }
    setCargando(true);
    try {
      const filas = await registroPagos(f);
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
      filas.map((r) => ({
        Periodo: r.periodo,
        "Fecha de cierre": r.fecha_cierre,
        "N°": r.trabajador_id,
        Trabajador: r.nombre,
        DNI: r.dni,
        Puesto: r.cargo,
        "Tipo de sueldo": r.tipo_sueldo,
        Pensión: r.pension,
        Días: r.dias,
        Horas: r.horas,
        "Bruto (S/)": r.bruto,
        "AFP/ONP (S/)": r.descuento_afp,
        "Neto (S/)": r.neto,
        "Bonos y viáticos (S/)": r.conceptos,
        "Adelantos (S/)": r.adelantos,
        "Total pagado (S/)": r.total_pagar,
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
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-fg">Registro de pagos</p>
        <button type="button" onClick={() => setF(VACIO)} className="flex items-center gap-1 text-xs font-semibold text-azul-700 underline" data-registro-limpiar>
          <Eraser size={12} /> Limpiar filtros (todos los pagos)
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        <Select
          className="h-9"
          value={f.trabajadorId}
          onChange={(e) => set("trabajadorId")(e.target.value)}
          placeholder="Todos los trabajadores"
          options={trabajadores.map((t) => ({ value: t.id, label: `N° ${t.id} · ${t.nombre}` }))}
        />
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-plomo-400" />
          <Input value={f.nombre} onChange={(e) => set("nombre")(e.target.value)} placeholder="Nombre o DNI…" className="h-9 pl-9" />
        </div>
        <Input value={f.periodo} onChange={(e) => set("periodo")(e.target.value)} placeholder="Periodo (ej: ABRIL 2026, SEMANA 14)…" className="h-9" />
        <label className="flex items-center gap-2 text-xs text-plomo-600">
          Desde
          <Input type="date" value={f.desde} onChange={(e) => set("desde")(e.target.value)} className="h-9" />
        </label>
        <label className="flex items-center gap-2 text-xs text-plomo-600">
          Hasta
          <Input type="date" value={f.hasta} onChange={(e) => set("hasta")(e.target.value)} className="h-9" />
        </label>
        <Select
          className="h-9"
          value={f.regimen}
          onChange={(e) => set("regimen")(e.target.value)}
          placeholder="Planilla y RH"
          options={[
            { value: "PLANILLA", label: "Planilla (AFP/ONP)" },
            { value: "RH", label: "RH (sin AFP/ONP)" },
          ]}
        />
        <Select className="h-9" value={f.area} onChange={(e) => set("area")(e.target.value)} placeholder="Todas las áreas" options={areas.map((a) => ({ value: a, label: a }))} />
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={excel} disabled={cargando} data-registro-pagos="excel" title="Descargar los pagos filtrados en Excel">
          <FileSpreadsheet size={16} /> Excel
        </Button>
        <Button variant="secondary" onClick={pdf} disabled={cargando} data-registro-pagos="pdf" title="Descargar los pagos filtrados en PDF A4">
          <FileDown size={16} /> PDF
        </Button>
      </div>
      <p className="mt-2 text-xs text-plomo-500">Los filtros se combinan. Sin filtros descarga todos los pagos guardados.</p>
    </div>
  );
}
