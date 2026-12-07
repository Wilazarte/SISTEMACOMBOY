"use client";

import { useParams } from "next/navigation";
import { RegistroModulo } from "@/components/registros/RegistroModulo";
import { defRegistro } from "@/lib/registrosDef";

/** Fichas del módulo guardadas como registro (lib/registrosDef.ts). Solo las de este módulo. */
export default function Page() {
  const { slug } = useParams<{ slug: string }>();
  const def = defRegistro(slug);
  if (!def || def.modulo !== "PRODUCCION") return <p className="p-6 text-white">Esta ficha no pertenece a este módulo.</p>;
  return <RegistroModulo slug={slug} />;
}
