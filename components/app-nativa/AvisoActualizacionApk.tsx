"use client";

// Aviso dentro de la app Android cuando hay un APK nuevo (ver lib/movil/actualizarApk.ts).
// "Descargar" abre el enlace en el navegador del celular; al terminar, se toca el archivo para instalarlo.

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { abrirEnlaceExterno } from "@/lib/abrirExterno";
import { buscarActualizacionApk, type ActualizacionApk } from "@/lib/movil/actualizarApk";

export function AvisoActualizacionApk() {
  const [nueva, setNueva] = useState<ActualizacionApk | null>(null);
  const [cerrado, setCerrado] = useState(false);

  useEffect(() => {
    let vivo = true;
    buscarActualizacionApk().then((a) => {
      if (vivo) setNueva(a);
    });
    return () => {
      vivo = false;
    };
  }, []);

  if (!nueva || cerrado) return null;
  return (
    <div role="status" className="fixed inset-x-2 bottom-2 z-[90] flex items-center gap-3 rounded-xl border border-plomo-200 bg-surface px-4 py-3 shadow-pop">
      <Download size={18} className="shrink-0 text-corp" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-fg">Hay una versión nueva de la app</p>
        <p className="text-xs text-plomo-500">Descárgala e instálala encima; tus datos se mantienen.</p>
      </div>
      <button onClick={() => void abrirEnlaceExterno(nueva.url)} className="rounded-lg bg-corp px-3 py-1.5 text-xs font-semibold text-white">
        Descargar
      </button>
      <button onClick={() => setCerrado(true)} className="rounded-lg p-1 text-plomo-500 hover:bg-plomo-100" aria-label="Cerrar">
        <X size={16} />
      </button>
    </div>
  );
}
