"use client";

// Tarjetas de los módulos en el INICIO de SOPORTE (Williams 2026-12-08). Colores de la paleta Pizarra con acentos de
// Petróleo y cobre; colores lisos, sin degradados ni diseño abstracto. Solo SOPORTE (InicioModulo lo decide).

import { useEffect, useMemo, useState } from "react";
import { BarChart3, BookOpen, CircleDollarSign, Cog, Receipt, ShieldAlert, Store, Truck, Users, Warehouse, type LucideIcon } from "lucide-react";
import { listarAccesos, type AccesoSistema } from "@/lib/accesos";
import { useNotifFlujo } from "@/lib/notificacionesFlujo";
import { usePuente } from "@/lib/puente";
import { calcularTarjetas, comunicacionDe, resumenAccesos, type NivelRiesgo, type TarjetaModulo } from "@/lib/soporteModulos";
import { irA } from "@/lib/navegacion";

const ICONO: Record<string, LucideIcon> = {
  finanzas: CircleDollarSign,
  contabilidad: BookOpen,
  planilla: Users,
  logistica: Truck,
  almacen: Warehouse,
  produccion: Cog,
  ventas: Receipt,
  secocha: Store,
  abancay: Store,
  gerencia: BarChart3,
};

/** Colores de cabecera por módulo (paleta Pizarra + acentos Petróleo y cobre). */
const CABECERA: Record<string, { fondo: string; texto: string }> = {
  finanzas: { fondo: "#0F3D3E", texto: "#FFFFFF" },
  contabilidad: { fondo: "#7A3A10", texto: "#FFFFFF" },
  planilla: { fondo: "#4A5C6A", texto: "#FFFFFF" },
  logistica: { fondo: "#11212D", texto: "#FFFFFF" },
  almacen: { fondo: "#5D6B6B", texto: "#FFFFFF" },
  produccion: { fondo: "#C6601F", texto: "#FFFFFF" },
  ventas: { fondo: "#7FB3B8", texto: "#06141B" },
  secocha: { fondo: "#06141B", texto: "#FFFFFF" },
  abancay: { fondo: "#253745", texto: "#FFFFFF" },
  gerencia: { fondo: "#9BA8AB", texto: "#06141B" },
};

const RIESGO: Record<NivelRiesgo, { fondo: string; texto: string; borde: string }> = {
  Bajo: { fondo: "#BDD7D8", texto: "#06141B", borde: "#7FB3B8" },
  Medio: { fondo: "#F3E0CC", texto: "#7A3A10", borde: "#C6601F" },
  Alto: { fondo: "#F7CBCA", texto: "#6E1A1A", borde: "#B23B3B" },
};

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-PE", { day: "2-digit", month: "short", year: "numeric" }) : "Sin cambios");

export function TarjetasModulos() {
  const [accesos, setAccesos] = useState<AccesoSistema[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let vivo = true;
    listarAccesos()
      .then((lista) => vivo && setAccesos(lista))
      .catch((e: unknown) => vivo && setError(e instanceof Error ? e.message : "No se pudieron cargar los accesos."));
    return () => {
      vivo = false;
    };
  }, []);

  // Comunicación de cada área: avisos sin leer y envíos del puente por atender
  const { items: avisos } = useNotifFlujo(true);
  const { envios } = usePuente();
  const pendientesDe = (area: string) => ({
    avisos: avisos.filter((n) => !n.leida && n.modulo === (area === "COMERCIAL" ? "VENTAS" : area)).length,
    puente: envios.filter((e) => e.destino === area && (e.estado === "ENVIADA" || e.estado === "RECIBIDA")).length,
  });

  const tarjetas = useMemo(() => (accesos ? calcularTarjetas(accesos) : []), [accesos]);
  const resumen = useMemo(() => (accesos ? resumenAccesos(accesos) : null), [accesos]);

  return (
    <section aria-label="Módulos" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#253745] bg-[#11212D] px-5 py-3 text-white">
        <h2 className="text-[13px] font-bold uppercase tracking-wide">Módulos del ERP</h2>
        {resumen ? (
          <div className="flex flex-wrap gap-2 text-[12px]">
            <Pastilla etiqueta="Cuentas" valor={resumen.total} />
            <Pastilla etiqueta="Activas" valor={resumen.activas} />
            <Pastilla etiqueta="Pendientes de firma" valor={resumen.pendientes} />
            <Pastilla etiqueta="Suspendidas" valor={resumen.suspendidas} />
            <Pastilla etiqueta="Cesadas" valor={resumen.cesadas} />
          </div>
        ) : (
          <span className="text-[12px] text-[#CCD0CF]">{error || "Cargando accesos…"}</span>
        )}
      </div>

      {accesos && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {tarjetas.map((t) => (
            <TarjetaModuloView key={t.def.id} t={t} pendientesDe={pendientesDe} />
          ))}
        </div>
      )}
    </section>
  );
}

function Pastilla({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  return (
    <span className="rounded-md bg-[#253745] px-2.5 py-1">
      {etiqueta}: <b className="text-white">{valor}</b>
    </span>
  );
}

function TarjetaModuloView({ t, pendientesDe }: { t: TarjetaModulo; pendientesDe: (area: string) => { avisos: number; puente: number } }) {
  const com = comunicacionDe(t.def.id);
  const pend = com ? pendientesDe(com.area) : null;
  const Icono = ICONO[t.def.id] ?? Cog;
  const cab = CABECERA[t.def.id] ?? { fondo: "#11212D", texto: "#FFFFFF" };
  const riesgo = RIESGO[t.riesgo];
  const sinConfig = t.sinPermisos + t.pendientes + t.inactivas === 0;

  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-[#9BA8AB] bg-[#F1F7F7] text-[#06141B] shadow-sm">
      <header className="flex items-center gap-3 px-4 py-3" style={{ background: cab.fondo, color: cab.texto }}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20">
          <Icono size={18} aria-hidden />
        </span>
        <h3 className="min-w-0 flex-1 truncate text-[15px] font-bold uppercase tracking-wide">{t.def.nombre}</h3>
      </header>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <p className="text-[12.5px] leading-snug text-[#253745]">{t.def.resumen}</p>

        <div className="grid grid-cols-3 gap-2">
          <Dato titulo="Activas" valor={t.activas} />
          <Dato titulo="Con acceso" valor={t.total} />
          <Dato titulo="Adicionales" valor={t.adicionales} />
        </div>

        <div className="flex items-center justify-between gap-2 rounded-lg px-3 py-2" style={{ background: riesgo.fondo, color: riesgo.texto, borderLeft: `4px solid ${riesgo.borde}` }}>
          <span className="flex items-center gap-1.5 text-[12px] font-bold uppercase">
            <ShieldAlert size={14} aria-hidden /> Riesgo de vulneración
          </span>
          <span className="text-[13px] font-bold">{t.riesgo}</span>
        </div>

        <div className="rounded-lg bg-[#D5E5E5] px-3 py-2 text-[12px] text-[#253745]">
          <p className="mb-1 font-semibold uppercase tracking-wide text-[11px]">Configuración</p>
          {sinConfig ? (
            <p>Completa. Sin pendientes.</p>
          ) : (
            <ul className="list-disc space-y-0.5 pl-4">
              {t.motivos.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
        </div>

        {com && pend && (
          <div className="rounded-lg bg-white px-3 py-2 text-[12px] text-[#253745]">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide">Comunicación</p>
            <p>
              Avisos sin leer: <b>{pend.avisos}</b> · Puente por atender: <b>{pend.puente}</b>
            </p>
            <p>Recibe de: {com.recibeDe.join(", ") || "nadie"}</p>
            <p>Envía a: {com.enviaA.join(", ") || "nadie (solo mira)"}</p>
          </div>
        )}

        <p className="text-[11.5px] text-[#4A5C6A]">
          {t.nombres.length > 0 ? `Activas: ${t.nombres.slice(0, 3).join(", ")}${t.nombres.length > 3 ? ` y ${t.nombres.length - 3} más` : ""}` : "Sin personas activas en este módulo."}
        </p>
        <p className="text-[11px] text-[#6B7B80]">Último cambio: {fecha(t.ultimaModificacion)}</p>

        <div className="mt-auto grid grid-cols-2 gap-2 pt-1">
          <button type="button" onClick={() => irA(t.def.home)} className="col-span-2 rounded-lg bg-[#BDD7D8] px-3 py-2 text-[12.5px] font-semibold text-[#06141B] hover:brightness-95">
            Abrir módulo
          </button>
          <button type="button" onClick={() => irA(`/dashboard/accesos?modulo=${t.def.id}`)} className="rounded-lg bg-[#5D6B6B] px-3 py-2 text-[12.5px] font-semibold text-white hover:brightness-95">
            Dar acceso
          </button>
          <button type="button" onClick={() => irA("/dashboard/accesos")} className="rounded-lg bg-[#DDD3D3] px-3 py-2 text-[12.5px] font-semibold text-[#06141B] hover:brightness-95">
            Ver accesos
          </button>
        </div>
      </div>
    </article>
  );
}

function Dato({ titulo, valor }: { titulo: string; valor: number }) {
  return (
    <div className="rounded-lg bg-white px-2 py-2 text-center">
      <p className="text-[18px] font-bold leading-none text-[#06141B]">{valor}</p>
      <p className="mt-1 text-[10.5px] uppercase tracking-wide text-[#4A5C6A]">{titulo}</p>
    </div>
  );
}
