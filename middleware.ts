import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { RUTA_CREADOR, RUTA_LOGIN_SUCURSAL, RUTA_SUCURSAL, puedeVer, veTesoreria, type RolAuth, type Sesion } from "@/lib/permisos";
import { RUTA_NO_AUTORIZADO, homeAsignado } from "@/lib/permisosPlanta";

// =====================================================================
// ERP privado: sin sesión no se sirve ninguna página, se va al login.
// En los módulos, además, sin permiso no se entra (mismas reglas que el navegador,
// lib/permisos.ts). Los datos los protege RLS en Supabase.
// =====================================================================

const LOGIN = "/login";
const esLogin = (ruta: string) => ruta === LOGIN || ruta.startsWith(`${LOGIN}/`) || ruta === RUTA_LOGIN_SUCURSAL;

// ERP Comercial (/erp/*, antes COMBOY-ERP): ya no tiene login propio, usa esta misma sesión.
// Solo queda público lo que Meta (WhatsApp) consulta sin sesión: el webhook, la política de privacidad
// y los archivos estáticos que descarga al enviar multimedia (fichas PDF, /uploads).
// Portal de clientes (/erp/api/portal): lo llama la web comboyvid.com/clientes con su propia clave (PORTAL_API_KEY),
// y cada dato exige además el token que da el código SMS del cliente. No usa la sesión del ERP.
const PUBLICAS_ERP_COMERCIAL = ["/erp/api/whatsapp/webhook", "/api/whatsapp/webhook", "/erp/privacidad", "/privacidad", "/fichas", "/uploads", "/erp/api/portal"];
const esPublica = (ruta: string) => PUBLICAS_ERP_COMERCIAL.some((r) => ruta === r || ruta.startsWith(`${r}/`));
const esApi = (ruta: string) => ruta.startsWith("/api/") || ruta.startsWith("/erp/api/");

/**
 * Tiempo máximo por llamada a Supabase desde el middleware. Sin límite, una llamada colgada
 * (red lenta, Supabase sin respuesta) hacía que Vercel cortara con 504 MIDDLEWARE_INVOCATION_TIMEOUT.
 * Si se pasa el límite, se niega el acceso (fail closed): nunca se sirve una página sin verificar la sesión.
 */
const LIMITE_SUPABASE_MS = 4000;
const fetchConLimite: typeof fetch = (input, init) => {
  const control = new AbortController();
  const corte = setTimeout(() => control.abort(), LIMITE_SUPABASE_MS);
  init?.signal?.addEventListener("abort", () => control.abort());
  return fetch(input, { ...init, signal: control.signal }).finally(() => clearTimeout(corte));
};

/** Rutas de módulos cuyo permiso se revisa en el servidor (el resto solo exige sesión). */
const MODULOS = ["/dashboard", RUTA_SUCURSAL, "/erp", "/gerencia", "/logistica", "/almacen", "/finanzas", "/produccion", "/ventas", "/soporte"];
const enModulo = (ruta: string) => MODULOS.some((m) => ruta === m || ruta.startsWith(`${m}/`));

export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const ruta = req.nextUrl.pathname;
  if (esLogin(ruta) || esPublica(ruta)) return res;

  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll(cookiesToSet) {
        // Token renovado: se copia a la petición y a la respuesta
        cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        cookiesToSet.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
    global: { fetch: fetchConLimite },
  });

  const enSecocha = ruta === RUTA_SUCURSAL || ruta.startsWith(`${RUTA_SUCURSAL}/`);
  const ir = (destino: string, siguiente?: boolean) => {
    const url = req.nextUrl.clone();
    url.pathname = destino;
    url.search = siguiente ? `?siguiente=${encodeURIComponent(ruta + req.nextUrl.search)}` : "";
    const r = NextResponse.redirect(url);
    res.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  };

  // Si Supabase no responde a tiempo se niega el acceso (no se sirve nada sin verificar la sesión)
  const sinRespuesta = () =>
    esApi(ruta)
      ? NextResponse.json({ error: "SERVICIO_LENTO", mensaje: "No se pudo verificar la sesión. Intente de nuevo." }, { status: 503 })
      : ir(enSecocha ? RUTA_LOGIN_SUCURSAL : LOGIN);

  // getClaims valida la firma del token: una cookie inventada no pasa
  let uid: string | undefined;
  try {
    const { data } = await sb.auth.getClaims();
    uid = data?.claims?.sub;
  } catch {
    return sinRespuesta();
  }
  if (!uid) {
    if (esApi(ruta)) return NextResponse.json({ error: "SIN_SESION", mensaje: "Inicie sesión." }, { status: 401 });
    return ir(enSecocha ? RUTA_LOGIN_SUCURSAL : LOGIN, !enSecocha && ruta.startsWith("/dashboard/"));
  }

  // Las páginas sueltas (/, /seleccionar-modulo, /api…) solo piden sesión
  if (ruta === RUTA_NO_AUTORIZADO || !enModulo(ruta)) return res;

  // "*": modulo_asignado y activo (20261106_perfiles_asignacion.sql) son opcionales hasta correr su SQL
  let p: Record<string, any> | null = null;
  try {
    const { data } = await sb.from("perfiles").select("*").eq("id", uid).maybeSingle();
    p = data;
  } catch {
    return sinRespuesta();
  }
  if (!p || p.activo === false) return ir(enSecocha ? RUTA_LOGIN_SUCURSAL : LOGIN);
  const sesion: Sesion = { usuario: p.usuario, rol: p.rol as RolAuth, nombre: p.nombre, modulos: p.modulos ?? [], soloLectura: !!p.solo_lectura, moduloAsignado: p.modulo_asignado ?? undefined, rolesExtra: Array.isArray(p.roles_extra) ? (p.roles_extra as RolAuth[]) : [] };

  // Perfiles asignados (pedido de Williams, 2026-10-30): quien no es SOPORTE entra solo a su módulo;
  // /dashboard y cualquier ruta sin permiso lo llevan a su INICIO (/almacen, /finanzas, /logistica, /produccion, /ventas)
  const asignado = enSecocha ? null : homeAsignado(sesion);
  if (ruta === "/dashboard") return asignado ? ir(asignado) : res;

  const permitido = ruta === "/dashboard/compras" ? veTesoreria(sesion) : puedeVer(sesion, ruta);
  // APIs del ERP Comercial: sin permiso, JSON (el fetch del cliente no debe recibir la página de redirección)
  if (!permitido && esApi(ruta)) return NextResponse.json({ error: "SIN_PERMISO", mensaje: "No tiene acceso al ERP Comercial." }, { status: 403 });
  // Emitir OP es solo de Logística: quien no lo es ve "Solo Logística puede emitir OP"
  if (!permitido && /^\/logistica\/(crear-op|orden-produccion)(\/|$)/.test(ruta)) {
    const url = req.nextUrl.clone();
    url.pathname = RUTA_NO_AUTORIZADO;
    url.search = "?motivo=op";
    const r = NextResponse.redirect(url);
    res.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  }
  if (!permitido && asignado) return ir(asignado);
  // Sin módulos asignados se deja pasar: el layout muestra el aviso (evita el bucle con /login)
  if (!permitido && (sesion.modulos.length > 0 || ruta.startsWith(RUTA_CREADOR))) return ir(enSecocha ? RUTA_LOGIN_SUCURSAL : RUTA_NO_AUTORIZADO);
  return res;
}

export const config = {
  // Todo menos archivos estáticos (_next, imágenes, íconos) y robots.txt
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|.*\\.(?:png|jpg|jpeg|svg|webp|ico|gif|css|js|woff2?)$).*)"],
};
