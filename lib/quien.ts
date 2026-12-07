// Quién hizo cada paso (fase 2 de los 4 módulos, Williams 2026-12-07: "saber quién hizo qué").
// Desde 2026-12-07 cada evento del historial guarda la PERSONA (nombre de su cuenta) además del rol de negocio.
// Los eventos anteriores solo tienen el rol: se muestran tal cual (no se cambia ningún dato guardado).

import type { EventoHistorial } from "./types";

/** Nombre corto del responsable: la persona si se guardó, si no el rol (eventos antiguos). */
export const responsableDe = (e?: Pick<EventoHistorial, "usuario" | "persona"> | null): string | undefined =>
  e ? e.persona || (e.usuario ? String(e.usuario) : undefined) : undefined;

/** Texto completo para historiales: "Lizbeth Llaza (TESORERIA)" o solo el rol en eventos antiguos. */
export const quienHizo = (e?: Pick<EventoHistorial, "usuario" | "persona"> | null): string =>
  !e ? "" : e.persona ? `${e.persona} (${String(e.usuario ?? "")})` : String(e.usuario ?? "");
