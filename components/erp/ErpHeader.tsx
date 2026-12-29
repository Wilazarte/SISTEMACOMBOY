"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { LogOut, ShieldOff } from "lucide-react";
import { BotonTema } from "@/components/temas/SelectorTema";

const TIMES = '"Times New Roman", Times, serif';
export const NOMBRE_EMPRESA = "COMBOY VID";

/**
 * Barra superior de todos los módulos (pedido de Williams, 2026-10-29): izquierda logo + "ERP COMBOY VID",
 * centro el nombre del módulo actual en blanco con brillo dorado sobre el rojo abstracto del chat (Williams 2026-11-16; ocupa el espacio libre y no se monta sobre el buscador) (ALMACEN, LOGISTICA, FINANZAS, PRODUCCION…; viene de la ruta),
 * derecha buscador (Ctrl K), campana (`extra`), usuario (SO SOPORTE…) y salir.
 * No lleva botones a otros módulos: esos van en el dock y en Accesos rápidos, filtrados por permiso.
 */
export function ErpHeader({
  modulo,
  inicio = "/dashboard",
  usuario,
  iniciales,
  nombre,
  badge,
  onSalir,
  onSalirTodos,
  extra,
}: {
  /** Nombre del módulo actual (centro, en rojo). */
  modulo?: string;
  inicio?: string;
  usuario?: string;
  /** Iniciales del avatar (si no, las 2 primeras letras de `usuario`). */
  iniciales?: string;
  nombre?: string;
  /** Distintivo junto al usuario (ej. "Soporte Dueño"). */
  badge?: string;
  onSalir?: () => void;
  onSalirTodos?: () => void;
  extra?: ReactNode;
}) {
  return (
    <header className="fixed inset-x-0 top-0 z-40 flex h-[64px] items-center justify-between gap-3 cabecera-roja px-4 print:hidden lg:px-6">
      <Link href={inicio} className="z-10 flex shrink-0 items-center gap-3" aria-label="Inicio">
        <Image src="/logo-login.png" alt="COMBOY VID" width={900} height={334} priority className="logo-placa h-10 w-auto object-contain" />
        <span className="hidden whitespace-nowrap text-[18px] font-extrabold uppercase text-white lg:block" style={{ fontFamily: TIMES }}>
          ERP COMBOY VID
        </span>
      </Link>

      {modulo && (
        <h1
          className="pointer-events-none hidden min-w-0 flex-1 truncate px-2 text-center text-[20px] font-extrabold uppercase texto-modulo sm:block sm:text-[28px]"
          style={{ fontFamily: TIMES }}
        >
          {modulo}
        </h1>
      )}

      <div className="z-10 flex items-center gap-2">
        {/* Tema de color (paleta): mi usuario / este módulo / todo el ERP */}
        <BotonTema />
        {extra}
        {usuario && (
          <div className="flex items-center gap-3 rounded-full border border-white/[0.08] glass-blur py-1 pl-1 pr-3 lg:px-3 lg:py-1.5" title={nombre ?? usuario}>
            <span className="hidden h-8 w-8 items-center justify-center rounded-full bg-[#3f3f46] uppercase text-white md:flex" style={{ fontFamily: TIMES, fontSize: "14px" }}>
              {iniciales ?? usuario.slice(0, 2)}
            </span>
            <span className="hidden max-w-[150px] truncate text-sm font-semibold text-white md:block xl:max-w-[230px] 2xl:max-w-[340px]">{usuario}</span>
            {badge && <span className="hidden rounded-full grad-fuego px-2 py-0.5 text-[11px] font-semibold uppercase lg:inline">{badge}</span>}
            {onSalir && (
              <button type="button" onClick={onSalir} className="ml-1 rounded-full p-1 transition hover:bg-white/10" aria-label="Cerrar sesión en este equipo" title="Cerrar sesión en este equipo">
                <LogOut className="h-5 w-5 text-[#d4d4d8]" />
              </button>
            )}
            {onSalirTodos && (
              <button type="button" onClick={onSalirTodos} className="rounded-full p-1 transition hover:bg-white/10" aria-label="Cerrar sesión en todos los dispositivos" title="Cerrar sesión en todos los dispositivos">
                <ShieldOff className="h-5 w-5 text-[#d4d4d8]" />
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}

export default ErpHeader;
