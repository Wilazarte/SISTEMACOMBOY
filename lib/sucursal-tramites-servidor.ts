// Acceso de la sede Secocha a sus trámites (servidor). Usa la sesión de Supabase del usuario y la misma regla
// de módulo que el middleware (tieneSecocha). No da acceso al ERP Comercial: solo a /api/sucursal/tramites.
import { createClient } from "@/lib/supabase/server";
import { tieneSecocha, type Sesion } from "@/lib/permisos";

export const SEDE_SECOCHA = "SECOCHA";

export async function secochaUsuario(): Promise<{ usuario: string; nombre: string } | null> {
  const sb = createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return null;
  const { data: p } = await sb.from("perfiles").select("usuario, rol, nombre, modulos, roles_extra, activo, solo_lectura").eq("id", user.id).maybeSingle();
  if (!p || p.activo === false || p.solo_lectura) return null;
  const sesion = {
    usuario: p.usuario,
    rol: p.rol,
    nombre: p.nombre ?? p.usuario,
    modulos: p.modulos ?? [],
    rolesExtra: Array.isArray(p.roles_extra) ? p.roles_extra : [],
    soloLectura: false,
  } as unknown as Sesion;
  if (!tieneSecocha(sesion)) return null;
  return { usuario: p.usuario, nombre: p.nombre ?? p.usuario };
}
