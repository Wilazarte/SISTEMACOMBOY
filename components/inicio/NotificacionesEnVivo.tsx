"use client";

import { Bell } from "lucide-react";
import type { Sesion } from "@/lib/auth";
import { claveAvisos, type ModuloInicio } from "@/lib/inicioModulos";
import { irA } from "@/lib/navegacion";
import { useNotificaciones } from "@/lib/notificaciones";
import { NOMBRE_MODULO_NOTIF, abiertoPor, abrirAviso, abrirAvisoCalculado, useNotifFlujo, type NotifFlujo } from "@/lib/notificacionesFlujo";

// Notificaciones en vivo del INICIO (rediseño de Williams, 2026-10-30): siempre visibles, no detrás de la campana.
// Fuente: tabla notificaciones (avisos del flujo 26W, en vivo por Realtime; RLS: su módulo o asignadas a él).
// Sin el SQL 20261107_notificaciones_flujo.sql, los avisos calculados del ERP (los mismos de la campana).

/** Avisos que muestra la columna fija del INICIO (con scroll propio). */
const MAX = 20;

interface Aviso {
  id: string;
  titulo: string;
  detalle: string;
  href: string;
  nueva: boolean;
  /** Para ordenar (los calculados no tienen fecha: van después de los de la tabla). */
  fecha: string;
  /** Aviso de la tabla (al abrirlo se registra quién lo abrió). */
  n?: NotifFlujo;
  /** Aviso calculado: módulo, para el registro de aperturas. */
  modulo?: string;
}

const hace = (iso: string): string => {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
};

export function NotificacionesEnVivo({ sesion, modulo }: { sesion: Sesion | null; modulo: ModuloInicio }) {
  const flujo = useNotifFlujo(!!sesion);
  const calculadas = useNotificaciones(sesion);
  const clave = claveAvisos(modulo);

  const deTabla: Aviso[] = flujo.disponible
    ? flujo.items
        // SOPORTE ve todos; cada módulo, los suyos (RLS ya filtra; esto ordena lo que ve SOPORTE en otros INICIO)
        .filter((n) => modulo === "soporte" || n.modulo === clave)
        // Los REQ de Almacén los revisa Logística desde el 2026-12-07 (arquitectura de 4 módulos): la base aún los avisa a
        // FINANZAS (SQL 20261117), pero en el INICIO de Finanzas ya no se muestran; Logística los ve calculados (abajo)
        .filter((n) => !(clave === "FINANZAS" && n.tipo === "REQ_ALMACEN"))
        .map((n) => ({
          id: n.id,
          titulo: n.titulo,
          detalle: (n.tipo === "REQ_ALMACEN"
            ? ["Almacén → Logística", n.mensaje, hace(n.created_at)]
            : [NOMBRE_MODULO_NOTIF[n.modulo] ?? n.modulo, n.codigo_expediente, hace(n.created_at)]
          ).concat(abiertoPor(n)).filter(Boolean).join(" · "),
          href: n.href ?? "",
          nueva: !n.leida,
          fecha: n.created_at,
          n,
        }))
    : [];
  // Avisos calculados: todos, si aún no se corrió el SQL 20261107; si ya está, solo los REQ de Almacén → Logística
  // que la base todavía no avisó, para que Logística (quien los revisa desde 2026-12-07) siempre vea cada REQ pendiente.
  const veReqs = modulo === "logistica" || modulo === "soporte";
  const calc: Aviso[] = calculadas
    // REQ de Secocha ↔ Almacén de Arequipa: siempre calculados (no tienen aviso en la base)
    .filter((n) => !flujo.disponible || (veReqs && n.clave.startsWith("req:")) || ((modulo === "almacen" || veReqs) && n.clave.startsWith("reqaqp:")))
    .map((n) => ({ id: n.clave, titulo: n.titulo, detalle: `${n.modulo} · ${n.detalle}`, href: n.href, nueva: true, fecha: "", modulo: n.modulo }));
  const avisos: Aviso[] = [...calc, ...deTabla]
    .sort((a, b) => Number(b.nueva) - Number(a.nueva) || b.fecha.localeCompare(a.fecha))
    .slice(0, MAX);
  const nuevas = avisos.filter((a) => a.nueva).length;

  const ir = (a: Aviso) => {
    // Queda registrado quién abrió el aviso (SQL 20270121): los de la tabla y los calculados
    if (a.n) void abrirAviso(a.n);
    else void abrirAvisoCalculado(a.id, a.titulo, a.modulo ?? modulo);
    if (a.href) irA(a.href);
  };

  return (
    <section className="aviso-glass glass-blur rounded-xl p-4 pl-5" data-sin-guardar>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <Bell size={16} /> Notificaciones en vivo
          {nuevas > 0 && <span className="rounded-full grad-fuego px-2 py-0.5 text-[11px] font-bold">{nuevas}</span>}
        </h2>
        <span className="flex items-center gap-1.5 text-[12px] text-[#4ade80]">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#4ade80]" /> en vivo
        </span>
      </div>
      {avisos.length === 0 ? (
        <p className="text-[13px] text-[#9CA3AF]">Sin avisos pendientes.</p>
      ) : (
        <ul className="space-y-2 lg:max-h-[calc(100vh-12rem)] lg:overflow-y-auto lg:pr-1">
          {avisos.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.06] bg-white/[0.04] p-3 hover-cian">
              <div className="min-w-0">
                <p className="flex gap-2 text-[13px] font-medium text-white">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.nueva ? "bg-[#ff2a5f] shadow-[0_0_8px_rgba(255,42,95,0.8)]" : "bg-[#4B5563]"}`} />
                  <span className="min-w-0 break-words">{a.titulo}</span>
                </p>
                <p className="truncate pl-4 text-[12px] text-[#9CA3AF]">{a.detalle}</p>
              </div>
              {a.href && (
                <button type="button" onClick={() => ir(a)} className="shrink-0 btn-glass px-3 py-1.5 text-[12px] font-semibold">
                  Ir
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
