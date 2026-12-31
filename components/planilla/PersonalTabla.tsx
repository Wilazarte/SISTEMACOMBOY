"use client";

import { useMemo, useState } from "react";
import { FileDown, FileSpreadsheet, FileText, Search, Users, X } from "lucide-react";
import { Button, Card, CardHeader, Empty, Input, Select, Table, Td, cn, toast } from "@/components/ui";
import { BotonFiltros } from "@/components/ui/BotonFiltros";
import { useTogglePanel } from "@/hooks/useTogglePanel";
import { AFP_OPTIONS, TIPOS_SUELDO, fechaPE, frecuenciaPagoDe, soles } from "@/lib/storage";
import { guardarExcel } from "@/lib/guardarArchivo";
import { pdfFichaTrabajador, pdfPersonal, type FilaPersonalReporte } from "@/lib/pdf";
import type { TipoSueldo, Trabajador } from "@/lib/types";

const tipoSueldoTxt = (t: Trabajador) => TIPOS_SUELDO[t.tipoSueldo as TipoSueldo]?.label ?? String(t.tipoSueldo ?? "");
const hoyIso = () => new Date().toISOString().slice(0, 10);
// Mismo criterio que la planilla: afpTipo SIN = RH (sin AFP/ONP); el resto va en planilla con AFP/ONP
const regimenTxt = (t: Trabajador) => (t.afpTipo === "SIN" ? "RH" : "Planilla (AFP/ONP)");
const periodoPagoTxt = (t: Trabajador) => (frecuenciaPagoDe(t) === "MENSUAL" ? "Mensual" : "Semanal");
const pensionTxt = (t: Trabajador) => AFP_OPTIONS[t.afpTipo]?.label ?? String(t.afpTipo ?? "-");

/**
 * Tabla de personal (estilo Excel) para Planilla: N° · Trabajador · DNI · Sueldo · Área de trabajo · Cargo.
 * Buscador y filtros en el panel "Buscar / Filtrar" (cerrado por defecto). Exporta Excel o PDF con lo que se ve.
 */
export function PersonalTabla({ trabajadores }: { trabajadores: Trabajador[] }) {
  const { showFiltros, setShowFiltros } = useTogglePanel();
  const [q, setQ] = useState("");
  const [area, setArea] = useState("");
  const [verInactivos, setVerInactivos] = useState(false);

  const areas = useMemo(
    () => Array.from(new Set(trabajadores.map((t) => (t.areaTrabajo ?? "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, "es")),
    [trabajadores]
  );

  const filas = useMemo(() => {
    const texto = q.trim().toLowerCase();
    return trabajadores
      .filter((t) => verInactivos || t.activo)
      .filter((t) => !area || (t.areaTrabajo ?? "").trim() === area)
      .filter((t) => !texto || `${t.nombre} ${t.dni ?? ""} ${t.cargo ?? ""} ${t.areaTrabajo ?? ""} ${t.id}`.toLowerCase().includes(texto))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [trabajadores, q, area, verInactivos]);

  const activos = filas.filter((t) => t.activo).length;
  const activeFilters = [q.trim(), area, verInactivos ? "x" : ""].filter(Boolean).length;
  const textoFiltros = () => [q.trim() && `Buscar: "${q.trim()}"`, area && `Área: ${area}`, verInactivos && "Incluye inactivos"].filter(Boolean).join(" · ");

  const aReporte = (): FilaPersonalReporte[] =>
    filas.map((t) => ({
      nombre: t.nombre,
      dni: t.dni ?? "",
      sueldo: t.sueldo,
      tipoSueldo: tipoSueldoTxt(t),
      areaTrabajo: t.areaTrabajo ?? "",
      cargo: t.cargo ?? "",
      activo: t.activo,
      regimen: regimenTxt(t),
      periodoPago: periodoPagoTxt(t),
      fechaIngreso: t.fechaIngreso ?? "",
    }));

  const fichaPDF = (t: Trabajador) =>
    pdfFichaTrabajador({
      id: t.id,
      nombre: t.nombre,
      dni: t.dni ?? "",
      cargo: t.cargo ?? "",
      areaTrabajo: t.areaTrabajo ?? "",
      sede: t.sede ?? "",
      fechaIngreso: t.fechaIngreso ?? "",
      regimen: regimenTxt(t),
      pension: pensionTxt(t),
      sueldo: t.sueldo,
      tipoSueldo: tipoSueldoTxt(t),
      periodoPago: periodoPagoTxt(t),
      activo: t.activo,
    });

  const exportarExcel = async () => {
    if (!filas.length) return toast("No hay trabajadores para exportar con estos filtros", "error");
    const XLSX = await import("xlsx");
    const libro = XLSX.utils.book_new();
    const hoja = XLSX.utils.json_to_sheet(
      aReporte().map((f, i) => ({
        "N°": i + 1,
        Trabajador: f.nombre,
        DNI: f.dni,
        Régimen: f.regimen,
        "Sueldo (S/)": f.sueldo,
        "Tipo de sueldo": f.tipoSueldo,
        "Periodo de pago": f.periodoPago,
        Puesto: f.cargo,
        "Fecha de inicio": f.fechaIngreso,
        "Área de trabajo": f.areaTrabajo,
        Estado: f.activo ? "Activo" : "Inactivo",
      }))
    );
    hoja["!cols"] = [{ wch: 5 }, { wch: 36 }, { wch: 12 }, { wch: 18 }, { wch: 12 }, { wch: 14 }, { wch: 16 }, { wch: 22 }, { wch: 14 }, { wch: 22 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(libro, hoja, "Personal");
    await guardarExcel(libro, `Personal-planilla-${hoyIso()}.xlsx`);
  };

  const exportarPDF = () => {
    if (!filas.length) return toast("No hay trabajadores para exportar con estos filtros", "error");
    pdfPersonal({ filas: aReporte(), filtros: textoFiltros() });
  };

  return (
    <Card>
      <CardHeader
        title="Personal"
        subtitle={`${activos} activo(s)${verInactivos ? ` · ${filas.length - activos} inactivo(s)` : ""} · ${filas.length} en la lista`}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={exportarPDF} disabled={filas.length === 0} title="Exportar el personal en PDF A4 (con los filtros actuales)" data-exportar-personal="pdf">
              <FileDown size={16} /> Exportar PDF
            </Button>
            <Button variant="secondary" onClick={exportarExcel} disabled={filas.length === 0} title="Exportar el personal a Excel (con los filtros actuales)" data-exportar-personal="excel">
              <FileSpreadsheet size={16} /> Exportar Excel
            </Button>
          </div>
        }
      />

      <div className="panel-filtros flex flex-wrap items-center gap-2 border-b border-plomo-100 px-4 py-2">
        <BotonFiltros abierto={showFiltros} onClick={() => setShowFiltros(!showFiltros)} activos={activeFilters} />
        {showFiltros && (
          <div className="flex w-full flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-plomo-400" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre, DNI, cargo, área…" className="h-9 pl-9" />
              {q && (
                <button type="button" onClick={() => setQ("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-plomo-400 hover:text-plomo-700" aria-label="Limpiar búsqueda">
                  <X size={14} />
                </button>
              )}
            </div>
            <Select className="h-9 w-auto min-w-[180px]" value={area} onChange={(e) => setArea(e.target.value)} placeholder="Todas las áreas" options={areas.map((a) => ({ value: a, label: a }))} />
            <label className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-plomo-200 bg-surface px-3 text-sm font-medium text-slate-700">
              <input type="checkbox" checked={verInactivos} onChange={(e) => setVerInactivos(e.target.checked)} className="h-4 w-4 accent-red-600" /> Mostrar inactivos
            </label>
          </div>
        )}
      </div>

      {trabajadores.length === 0 ? (
        <div className="p-5">
          <Empty icon={<Users size={28} />} text="Aún no hay trabajadores registrados." />
        </div>
      ) : filas.length === 0 ? (
        <div className="p-5">
          <Empty icon={<Users size={28} />} text="Ningún trabajador coincide con la búsqueda o los filtros." />
        </div>
      ) : (
        <Table
          tarjetas
          head={["N°", "Trabajador", "DNI", "Régimen", "Sueldo", "Pago", "Área de trabajo", "Puesto", "Inicio", "Ficha"]}
        >
          {filas.map((t, i) => (
            <tr key={t.id} className={cn(!t.activo && "text-slate-400")}>
              <Td className="text-plomo-500">{i + 1}</Td>
              <Td>
                <span className="font-semibold text-fg">{t.nombre}</span>
                {!t.activo && <span className="ml-2 text-xs font-semibold text-red-600">INACTIVO</span>}
              </Td>
              <Td className="font-mono">{t.dni || "-"}</Td>
              <Td className="whitespace-nowrap">{regimenTxt(t)}</Td>
              <Td className="whitespace-nowrap">
                {soles(t.sueldo)}
                <span className="ml-1 text-xs text-plomo-500">{tipoSueldoTxt(t)}</span>
              </Td>
              <Td className="whitespace-nowrap">{periodoPagoTxt(t)}</Td>
              <Td>{t.areaTrabajo || <span className="text-plomo-400">Sin área</span>}</Td>
              <Td>{t.cargo || "-"}</Td>
              <Td className="whitespace-nowrap">{t.fechaIngreso ? fechaPE(t.fechaIngreso) : "-"}</Td>
              <Td>
                <button
                  type="button"
                  onClick={() => fichaPDF(t)}
                  className="flex items-center gap-1 rounded border border-plomo-200 px-2 py-1 text-xs font-semibold text-azul-900 hover:border-corp hover:bg-red-50"
                  title="Descargar la ficha de este trabajador en PDF"
                  data-ficha-pdf={t.id}
                >
                  <FileText size={12} /> PDF
                </button>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <p className="px-4 py-2 text-xs text-plomo-500">Suma de sueldos de los activos mostrados: {soles(filas.filter((t) => t.activo).reduce((a, t) => a + t.sueldo, 0))}</p>
    </Card>
  );
}

export default PersonalTabla;
