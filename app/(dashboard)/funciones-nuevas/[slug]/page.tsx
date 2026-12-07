"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeftRight, Hammer, Target } from "lucide-react";
import { funcionNueva } from "@/lib/funcionesNuevas";
import { MODULOS_ERP, type ModuloERP } from "@/lib/modulosERP";

const MODULO: Record<string, ModuloERP> = { ventas: "comercial", logistica: "logistica", produccion: "produccion", finanzas: "finanzas" };

/**
 * Ficha de una función nueva aprobada (arquitectura de 4 módulos, Williams 2026-12-07) que aún no tiene pantalla.
 * Su botón ya está en el INICIO del módulo; aquí se explica qué hará y con qué módulo se comunica.
 */
export default function FuncionNuevaPage() {
  const { slug } = useParams<{ slug: string }>();
  const f = funcionNueva(slug);
  const router = useRouter();
  // Ya programada: va directo a su pantalla (enlaces antiguos a la ficha)
  useEffect(() => {
    if (f?.destino) router.replace(f.destino);
  }, [f, router]);
  if (f?.destino) return null;
  if (!f) return <p className="p-6 text-white">Función no encontrada.</p>;
  return (
    <div className="w-full max-w-3xl space-y-4 text-white">
      <header className="rounded-xl border border-white/[0.08] glass-card px-5 py-4">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-[#93c5fd]">
          {MODULOS_ERP[MODULO[f.modulo]].titulo} · {f.grupo}
        </p>
        <h1 className="text-2xl font-bold">{f.titulo}</h1>
        <span className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-amber-400/50 px-2 py-0.5 text-[12px] font-semibold text-amber-300">
          <Hammer size={13} /> En preparación: aprobada en el plan de 4 módulos, aún sin pantalla
        </span>
      </header>
      <section className="space-y-3 rounded-xl border border-white/[0.08] glass-card px-5 py-4 text-[14px]">
        <p>{f.descripcion}</p>
        <p className="flex items-start gap-2 text-[#d1d5db]">
          <Target size={16} className="mt-0.5 shrink-0 text-[#4ade80]" /> {f.beneficio}
        </p>
        {f.conecta && (
          <p className="flex items-start gap-2 text-[#d1d5db]">
            <ArrowLeftRight size={16} className="mt-0.5 shrink-0 text-[#93c5fd]" /> Se comunica con {f.conecta}.
          </p>
        )}
      </section>
    </div>
  );
}
