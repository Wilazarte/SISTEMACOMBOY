// Edge Function gestionar-acceso (Supabase, Deno). Panel de accesos al sistema (Williams, 2026-12-05).
// Solo SOPORTE (perfil creador o soporte) la puede usar. Crea y administra las cuentas de Auth con service role,
// que nunca llega al navegador. Cada cambio queda en accesos_bitacora con quién lo hizo.
//
// Acciones (body JSON, POST):
//   { accion: "listar" }
//   { accion: "crear", dni, nombre_completo, celular, correo, puesto, fecha_inicio, fecha_cese?, modulo, modulos_extra?, trabajador_id? }
//   { accion: "actualizar", id, ...mismos campos }
//   { accion: "firma", id }        SOPORTE confirma que el formulario firmado (y con huella) está archivado → activa
//   { accion: "suspender", id }    / { accion: "reactivar", id }  / { accion: "cesar", id }
//   { accion: "enlace", id }       genera un enlace para que la persona cree su contraseña (no se guarda)
//
// La contraseña inicial es aleatoria y nadie la conoce: la persona la define con el enlace de "enlace".
// Nunca se borra una cuenta: cesar o suspender la desactiva y queda en el historial.
//
// Secretos: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (los pone Supabase).
// Variable opcional: ACCESO_URL_REDIRECT (a dónde vuelve el enlace de contraseña). Por defecto https://erp.comboyvid.com.
// Esa URL debe estar en Supabase › Authentication › URL Configuration › Redirect URLs.

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Módulos que se pueden asignar. Debe coincidir con MODULOS_ACCESO en lib/accesos.ts.
// rol: valor de perfiles.rol (minúscula). modulos: rutas que el usuario puede ver. moduloAsignado: etiqueta en mayúscula.
// Arquitectura de 4 módulos (Williams 2026-12-07): Comercial (valor "ventas"), Logística con Almacén, Producción y
// Finanzas. Las rutas de cada módulo también las suma lib/modulosERP.ts en el navegador; aquí quedan guardadas en
// perfiles.modulos para que el perfil sea completo por sí solo.
// rolExtra: rol que se guarda en perfiles.roles_extra cuando el módulo es ADICIONAL (si falta, el mismo rol).
const MODULOS: Record<string, { rol: string; modulos: string[]; moduloAsignado: string; rolExtra?: string }> = {
  ventas: { rol: "ventas", modulos: ["/ventas", "/dashboard/ventas"], moduloAsignado: "VENTAS" },
  logistica: { rol: "logistica", modulos: ["/logistica", "/almacen", "/dashboard/compras", "/dashboard/almacen"], moduloAsignado: "LOGISTICA" },
  produccion: { rol: "produccion", modulos: ["/produccion", "/dashboard/produccion"], moduloAsignado: "PRODUCCION" },
  // Finanzas en tres áreas (Williams 2026-12-30). "finanzas" es Tesorería. Contabilidad usa el rol "tesoreria" en la base
  // (mismas políticas) y se distingue por modulo_asignado; como adicional se guarda "contabilidad" (SQL 20270309).
  finanzas: { rol: "tesoreria", modulos: ["/finanzas", "/dashboard/compras", "/dashboard/contable"], moduloAsignado: "FINANZAS" },
  contabilidad: { rol: "tesoreria", modulos: ["/contabilidad", "/dashboard/contable"], moduloAsignado: "CONTABILIDAD", rolExtra: "contabilidad" },
  almacen: { rol: "almacen", modulos: ["/logistica", "/almacen", "/dashboard/almacen"], moduloAsignado: "LOGISTICA" },
  planilla: { rol: "planilla", modulos: ["/planilla", "/dashboard/planilla"], moduloAsignado: "FINANZAS" },
  // Secocha (2026-12-08): administrador de la sede, el ERP completo en modo Secocha (como sucsecocha). Con solo
  // "/secocha" la cuenta no tenía pantallas (la antigua /secocha ya no existe). SQL 20270129 corrige las ya creadas.
  secocha: { rol: "sucursal", modulos: ["*"], moduloAsignado: "SECOCHA" },
  // Abancay (2026-12-25): misma cuenta de administrador de sede. La sede la pone el trigger por correo (20270301: abancay*).
  abancay: { rol: "sucursal", modulos: ["*"], moduloAsignado: "ABANCAY" },
  gerencia: { rol: "gerencia", modulos: ["/gerencia"], moduloAsignado: "GERENCIA" },
};

const RE_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // 1) Quién llama debe tener sesión y ser SOPORTE
  const auth = req.headers.get("Authorization") ?? "";
  const quien = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data: u } = await quien.auth.getUser();
  if (!u?.user) return json({ error: "Inicie sesión." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: perfilQuien } = await admin.from("perfiles").select("usuario, rol, es_admin, activo").eq("id", u.user.id).maybeSingle();
  if (!perfilQuien || perfilQuien.activo === false || !(perfilQuien.rol === "creador" || perfilQuien.rol === "soporte"))
    return json({ error: "Solo SOPORTE puede gestionar los accesos al sistema." }, 403);
  const actor: string = perfilQuien.usuario ?? u.user.email ?? "soporte";

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Cuerpo inválido." }, 400);
  }
  const accion = String(body.accion ?? "");

  // Cese automático antes de cada operación: las cuentas vencidas ya figuran como cesadas
  await admin.rpc("accesos_aplicar_cese");

  const bitacora = (acceso_id: string, accion: string, detalle: string) =>
    admin.from("accesos_bitacora").insert({ acceso_id, accion, detalle, usuario: actor });

  if (accion === "listar") {
    const { data, error } = await admin.from("accesos_sistema").select("*").order("creado_at", { ascending: false });
    if (error) return json({ error: error.message }, 500);
    return json({ accesos: data });
  }

  // ---- Validación de datos del formulario (crear y actualizar)
  const texto = (k: string) => String(body[k] ?? "").trim();
  const datos = {
    dni: texto("dni"),
    nombre_completo: texto("nombre_completo").toUpperCase(),
    celular: texto("celular").replace(/\s+/g, ""),
    correo: texto("correo").toLowerCase(),
    puesto: texto("puesto"),
    fecha_inicio: texto("fecha_inicio"),
    fecha_cese: texto("fecha_cese") || null,
    modulo: texto("modulo"),
    trabajador_id: texto("trabajador_id") || null,
  };
  // Módulos adicionales (Williams 2026-12-07: un usuario puede entrar a más de un módulo). El principal (modulo) da su
  // INICIO; los adicionales suman sus rutas y su rol en perfiles.roles_extra (SQL 20270120_multi_modulo.sql).
  const EXTRA_PERMITIDOS = ["ventas", "logistica", "produccion", "finanzas", "contabilidad", "almacen", "planilla"];
  const modulosExtra = [...new Set((Array.isArray(body.modulos_extra) ? body.modulos_extra : []).map((v) => String(v).trim()))]
    .filter((k) => EXTRA_PERMITIDOS.includes(k) && k !== datos.modulo);
  // Permisos por submódulo (Williams 2026-12-07): solo módulos que tiene el usuario, solo niveles válidos.
  // Se guarda lo que NO es "edicion" (lo demás es edición por defecto). SQL 20270123_permisos_submodulos.sql.
  const NIVELES_OK = ["lectura", "ninguno"];
  const conPermisos = "permisos_submodulos" in body;
  const permisosSubmodulos: Record<string, Record<string, string>> = {};
  const rawPermisos = body.permisos_submodulos && typeof body.permisos_submodulos === "object" ? (body.permisos_submodulos as Record<string, unknown>) : {};
  for (const [modulo, subs] of Object.entries(rawPermisos)) {
    if (![datos.modulo, ...modulosExtra].includes(modulo) || !subs || typeof subs !== "object") continue;
    const limpio: Record<string, string> = {};
    for (const [slug, nivel] of Object.entries(subs as Record<string, unknown>))
      if (/^[a-z0-9-]{1,60}$/.test(slug) && NIVELES_OK.includes(String(nivel))) limpio[slug] = String(nivel);
    if (Object.keys(limpio).length) permisosSubmodulos[modulo] = limpio;
  }
  const errores: string[] = [];
  if (!/^\d{8}$/.test(datos.dni)) errores.push("El DNI debe tener 8 dígitos.");
  if (!datos.nombre_completo) errores.push("Falta el nombre completo.");
  if (!/^9\d{8}$/.test(datos.celular)) errores.push("El WhatsApp debe tener 9 dígitos y empezar con 9.");
  if (!RE_CORREO.test(datos.correo)) errores.push("El correo no es válido.");
  if (!datos.puesto) errores.push("Falta el puesto.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha_inicio)) errores.push("Falta la fecha de inicio.");
  if (datos.fecha_cese && !/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha_cese)) errores.push("La fecha de cese no es válida.");
  if (datos.fecha_cese && datos.fecha_cese < datos.fecha_inicio) errores.push("La fecha de cese no puede ser anterior al inicio.");
  const mod = MODULOS[datos.modulo];
  if (!mod) errores.push("Elija el módulo que se le asigna.");
  if (mod && modulosExtra.length && !EXTRA_PERMITIDOS.includes(datos.modulo))
    errores.push("Secocha, Abancay y Gerencia no llevan módulos adicionales.");
  // Rutas y roles de todos los módulos del usuario (principal + adicionales)
  const rolesExtra = mod ? [...new Set(modulosExtra.map((k) => MODULOS[k].rolExtra ?? MODULOS[k].rol))] : [];
  const rutasTodas = mod ? [...new Set([...mod.modulos, ...modulosExtra.flatMap((k) => MODULOS[k].modulos)])] : [];
  // Solo se envían las columnas nuevas si hay módulos adicionales (así funciona aunque falte el SQL 20270120)
  const extraPerfil = (antes: unknown[] = []) => (modulosExtra.length || antes.length ? { roles_extra: rolesExtra } : {});
  const extraAcceso = (antes: unknown[] = []) => (modulosExtra.length || antes.length ? { modulos_extra: modulosExtra } : {});
  const extraPermisos = () => (conPermisos ? { permisos_submodulos: permisosSubmodulos } : {});

  if (accion === "crear" || accion === "actualizar") {
    if (errores.length) return json({ error: errores.join(" ") }, 400);
  }

  if (accion === "crear") {
    // DNI único: una persona, una cuenta activa o pendiente
    const { data: repetido } = await admin.from("accesos_sistema").select("id, nombre_completo, estado").eq("dni", datos.dni).neq("estado", "cesada").maybeSingle();
    if (repetido) return json({ error: `Ya existe un acceso para este DNI (${repetido.nombre_completo}, ${repetido.estado}).` }, 409);
    const { data: correoUsado } = await admin.from("accesos_sistema").select("id").ilike("correo", datos.correo).maybeSingle();
    if (correoUsado) return json({ error: "Ese correo ya tiene un acceso registrado." }, 409);

    // Contraseña aleatoria que nadie conoce: la persona la define con el enlace
    const clave = crypto.randomUUID() + crypto.randomUUID();
    const { data: creado, error: errAuth } = await admin.auth.admin.createUser({ email: datos.correo, password: clave, email_confirm: true });
    if (errAuth || !creado?.user) return json({ error: `No se pudo crear la cuenta: ${errAuth?.message ?? "sin respuesta"}` }, 500);
    const uid = creado.user.id;

    const iniciales = datos.nombre_completo.split(/\s+/).slice(0, 2).map((p) => p[0] ?? "").join("");
    const usuarioLogin = datos.correo;
    const { error: errPerfil } = await admin.from("perfiles").insert({
      id: uid,
      usuario: usuarioLogin,
      correo: datos.correo,
      email: datos.correo,
      rol: mod.rol,
      ...extraPerfil(),
      ...extraPermisos(),
      nombre: datos.nombre_completo,
      nombre_completo: datos.nombre_completo,
      modulos: rutasTodas,
      modulo_asignado: mod.moduloAsignado,
      avatar_iniciales: iniciales,
      solo_lectura: false,
      es_admin: false,
      activo: false, // hasta que firme el formulario
    });
    if (errPerfil) {
      await admin.auth.admin.deleteUser(uid);
      return json({ error: `No se pudo crear el perfil: ${errPerfil.message}` }, 500);
    }

    const { data: fila, error: errFila } = await admin
      .from("accesos_sistema")
      .insert({ ...datos, ...extraAcceso(), ...extraPermisos(), modulo: datos.modulo, user_id: uid, estado: "pendiente_firma", creado_por: actor, modificado_por: actor })
      .select("*")
      .single();
    if (errFila) {
      await admin.from("perfiles").delete().eq("id", uid);
      await admin.auth.admin.deleteUser(uid);
      return json({ error: `No se pudo guardar el acceso: ${errFila.message}` }, 500);
    }
    await bitacora(fila.id, "crear", `Acceso creado para ${datos.nombre_completo} (DNI ${datos.dni}), módulo ${datos.modulo}${modulosExtra.length ? ` + ${modulosExtra.join(", ")}` : ""}`);
    return json({ acceso: fila });
  }

  // ---- Acciones sobre un acceso existente
  const id = texto("id");
  if (!id) return json({ error: "Falta el acceso." }, 400);
  const { data: acc, error: errAcc } = await admin.from("accesos_sistema").select("*").eq("id", id).maybeSingle();
  if (errAcc || !acc) return json({ error: "Acceso no encontrado." }, 404);

  const cambiarPerfil = async (campos: Record<string, unknown>) => {
    if (acc.user_id) await admin.from("perfiles").update(campos).eq("id", acc.user_id);
  };

  if (accion === "actualizar") {
    if (acc.estado === "cesada") return json({ error: "Una cuenta cesada no se modifica. Cree un acceso nuevo." }, 409);
    const { data: otro } = await admin.from("accesos_sistema").select("id, nombre_completo").or(`dni.eq.${datos.dni},correo.ilike.${datos.correo}`).neq("id", id).neq("estado", "cesada").maybeSingle();
    if (otro) return json({ error: `El DNI o el correo ya están en otro acceso (${otro.nombre_completo}).` }, 409);
    const extrasAntes: unknown[] = Array.isArray(acc.modulos_extra) ? acc.modulos_extra : [];
    const cambios: Record<string, unknown> = { ...datos, ...extraAcceso(extrasAntes), ...extraPermisos(), modificado_por: actor, modificado_at: new Date().toISOString() };
    const { data: fila, error } = await admin.from("accesos_sistema").update(cambios).eq("id", id).select("*").single();
    if (error) return json({ error: error.message }, 500);
    if (acc.user_id) {
      await cambiarPerfil({ usuario: datos.correo, nombre: datos.nombre_completo, nombre_completo: datos.nombre_completo, correo: datos.correo, email: datos.correo, rol: mod!.rol, ...extraPerfil(extrasAntes), ...extraPermisos(), modulos: rutasTodas, modulo_asignado: mod!.moduloAsignado });
      if (datos.correo !== acc.correo) await admin.auth.admin.updateUserById(acc.user_id, { email: datos.correo, email_confirm: true });
    }
    const cambiados = ["nombre_completo", "correo", "puesto", "celular", "fecha_inicio", "fecha_cese", "modulo", "dni"].filter((k) => String((acc as Record<string, unknown>)[k] ?? "") !== String((datos as Record<string, unknown>)[k] ?? ""));
    if ([...extrasAntes].sort().join(",") !== [...modulosExtra].sort().join(",")) cambiados.push(`módulos adicionales (${modulosExtra.join(", ") || "ninguno"})`);
    await bitacora(id, "actualizar", cambiados.length ? `Cambió: ${cambiados.join(", ")}` : "Sin cambios de datos");
    return json({ acceso: fila });
  }

  if (accion === "firma") {
    if (acc.estado !== "pendiente_firma") return json({ error: "Solo se confirma la firma de una cuenta pendiente." }, 409);
    const ahora = new Date().toISOString();
    const { data: fila, error } = await admin.from("accesos_sistema").update({ estado: "activa", firma_at: ahora, firma_registrada_por: actor, modificado_por: actor, modificado_at: ahora }).eq("id", id).select("*").single();
    if (error) return json({ error: error.message }, 500);
    await cambiarPerfil({ activo: true });
    await bitacora(id, "firma", "Formulario firmado y archivado: cuenta activa");
    return json({ acceso: fila });
  }

  if (accion === "suspender" || accion === "reactivar" || accion === "cesar") {
    let estadoNuevo: string;
    if (accion === "suspender") {
      if (acc.estado !== "activa") return json({ error: "Solo se suspende una cuenta activa." }, 409);
      estadoNuevo = "suspendida";
    } else if (accion === "reactivar") {
      if (acc.estado !== "suspendida") return json({ error: "Solo se reactiva una cuenta suspendida." }, 409);
      estadoNuevo = "activa";
    } else {
      if (acc.estado === "cesada") return json({ error: "La cuenta ya está cesada." }, 409);
      if (acc.estado === "pendiente_firma") return json({ error: "La cuenta aún no está firmada. Si no va a ingresar, cree el acceso con otros datos." }, 409);
      estadoNuevo = "cesada";
    }
    const ahora = new Date().toISOString();
    const hoy = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
    const cambios: Record<string, unknown> = { estado: estadoNuevo, modificado_por: actor, modificado_at: ahora };
    if (accion === "cesar" && !acc.fecha_cese) cambios.fecha_cese = hoy;
    const { data: fila, error } = await admin.from("accesos_sistema").update(cambios).eq("id", id).select("*").single();
    if (error) return json({ error: error.message }, 500);
    await cambiarPerfil({ activo: estadoNuevo === "activa" });
    const etiqueta = { suspender: "Cuenta suspendida", reactivar: "Cuenta reactivada", cesar: "Cese registrado: cuenta desactivada" }[accion];
    await bitacora(id, accion, etiqueta);
    return json({ acceso: fila });
  }

  if (accion === "enlace") {
    if (acc.estado === "cesada") return json({ error: "Una cuenta cesada no recibe enlaces." }, 409);
    // Pantalla del ERP donde la persona crea su contraseña (app/login/crear-contrasena). La URL debe estar en
    // Supabase › Authentication › URL Configuration › Redirect URLs; si no, Supabase usa el "Site URL".
    const base = (Deno.env.get("ACCESO_URL_REDIRECT") ?? "https://erp.comboyvid.com").replace(/\/+$/, "");
    const redirect = base.endsWith("/crear-contrasena") ? base : `${base}/login/crear-contrasena`;
    const { data: enlace, error } = await admin.auth.admin.generateLink({ type: "recovery", email: acc.correo, options: redirect ? { redirectTo: redirect } : undefined });
    if (error || !enlace?.properties?.action_link) return json({ error: `No se pudo generar el enlace: ${error?.message ?? "sin respuesta"}` }, 500);
    await bitacora(id, "enlace", "Enlace para crear contraseña generado");
    return json({ enlace: enlace.properties.action_link });
  }

  return json({ error: `Acción desconocida: ${accion}` }, 400);
});
