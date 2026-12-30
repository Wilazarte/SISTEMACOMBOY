"use client";

import { useParams } from "next/navigation";
import { IrAccion } from "@/components/inicio/IrAccion";

/** /planilla/{accion}: abre la pantalla de un botón del INICIO. */
export default function Page() {
  const { accion } = useParams<{ accion: string }>();
  return <IrAccion modulo="planilla" accion={accion} />;
}
