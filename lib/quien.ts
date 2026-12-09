// Quién hizo cada paso (fase 2 de los 4 módulos, Williams 2026-12-07: "saber quién hizo qué").
// Desde 2026-12-07 cada evento del historial guarda la PERSONA (nombre de su cuenta) además del rol de negocio.
// Los eventos anteriores solo tienen el rol: se muestran tal cual (no se cambia ningún dato guardado).

import type { EventoHistorial } from "./types";

/**
 * Williams 2026-12-09: el historial mostraba correos (estrellaa@comboyvid.com) como responsable.
 * Un correo NUNCA es un nombre: si la persona guardada es un correo, se muestra el rol del evento.
 */
export const esCorreo = (t?: string | null): boolean => !!t && t.includes("@");

/** Nombre a mostrar: la persona guardada, salvo que sea un correo (eventos antiguos). */
const personaLegible = (persona?: string | null): string | undefined => (persona && !esCorreo(persona) ? persona.trim() || undefined : undefined);

/** Nombre corto del responsable: la persona si se guardó, si no el rol (eventos antiguos). */
export const responsableDe = (e?: Pick<EventoHistorial, "usuario" | "persona"> | null): string | undefined =>
  e ? personaLegible(e.persona) || (e.usuario ? String(e.usuario) : undefined) : undefined;

/** Texto completo para historiales: "Lizbeth Llaza (TESORERIA)" o solo el rol en eventos antiguos. */
export const quienHizo = (e?: Pick<EventoHistorial, "usuario" | "persona"> | null): string => {
  if (!e) return "";
  const persona = personaLegible(e.persona);
  return persona ? `${persona} (${String(e.usuario ?? "")})` : String(e.usuario ?? "");
};
