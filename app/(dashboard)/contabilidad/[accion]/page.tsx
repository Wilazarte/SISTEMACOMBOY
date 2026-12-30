"use client";

import { useParams } from "next/navigation";
import { IrAccion } from "@/components/inicio/IrAccion";

/** /contabilidad/{accion}: abre la pantalla de un botón del INICIO. */
export default function Page() {
  const { accion } = useParams<{ accion: string }>();
  return <IrAccion modulo="contabilidad" accion={accion} />;
}
