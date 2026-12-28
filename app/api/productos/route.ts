import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { UMBRAL_DUPLICADO, normalizarNombre, puedeCrearProductos, validarAltaSede, type AltaSede, type ProductoMaestro } from "@/lib/productos-modelos";
import { buscarFuncionSimilar } from "@/lib/productos-funcion";

type Similar = Pick<ProductoMaestro, "id" | "sku" | "nombre_display" | "nombre_normalizado" | "unidad"> & { similitud: number };

const faltaCatalogo = (e: { code?: string; message?: string }) => e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST202" || /does not exist|could not find/i.test(e.message ?? "");
const SIN_CATALOGO = { error: "SIN_CATALOGO", mensaje: "Falta el catálogo maestro en Supabase: ejecute supabase/migrations/20261022_unificar_productos.sql." };

/** GET /api/productos?q=temple blanco -> productos parecidos del catálogo maestro (pg_trgm). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ productos: [] });
  const sb = createClient();
  const { data, error } = await sb.rpc("productos_similares", { nombre: q, umbral: 0.3 });
  if (error) return NextResponse.json(faltaCatalogo(error) ? SIN_CATALOGO : { error: error.message }, { status: faltaCatalogo(error) ? 501 : 400 });
  return NextResponse.json({ productos: data ?? [] });
}

/**
 * POST /api/productos  { nombre, unidad, marca?, categoria?, descripcion?, forzar?, solicitudId? }
 * Alta en el catálogo maestro (quien tiene permiso de edición en Catálogo de productos, o creador / admin).
 * 409 PRODUCTO_YA_EXISTE  -> mismo nombre normalizado (o alias): se devuelve el producto a usar.
 * 409 PRODUCTO_EQUIVALENTE -> misma función y medidas con otro nombre: no se crea (sin forzar).
 * 409 PRODUCTO_SIMILAR    -> parecido > 80 % (pg_trgm): "¿Quisiste decir…?"; se crea igual con forzar: true.
 */
export async function POST(req: Request) {
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido (JSON)." }, { status: 400 });
  }
  const txt = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const nombre = txt(b.nombre);
  const norm = normalizarNombre(nombre);
  if (!norm) return NextResponse.json({ error: "DATOS_INVALIDOS", mensaje: "Ingrese el nombre del producto." }, { status: 400 });

  const sb = createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "SIN_SESION", mensaje: "Sesión vencida: vuelva a iniciar sesión." }, { status: 401 });
  // Ficha de Secocha (Williams 2026-12-08): cualquier usuario de la sede crea el producto llenando la ficha;
  // la base comprueba que sea usuario de sede (o central que trabaja en modo Secocha). Ver crear_producto_sede().
  const alta = b.alta && typeof b.alta === "object" ? (b.alta as AltaSede) : null;
  if (alta) {
    const hoyPE = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
    const err = validarAltaSede({ ...alta, precioCompra: Number(alta.precioCompra), precioVenta: Number(alta.precioVenta) }, hoyPE);
    if (err) return NextResponse.json({ error: "DATOS_INVALIDOS", mensaje: err }, { status: 400 });
  }
  const { data: perfil } = await sb.from("perfiles").select("rol, solo_lectura, permisos_submodulos, roles_extra, modulo_asignado").eq("id", user.id).maybeSingle();
  if (!alta && !puedeCrearProductos({ rol: perfil?.rol, soloLectura: perfil?.solo_lectura, permisosSubmodulos: perfil?.permisos_submodulos, rolesExtra: perfil?.roles_extra, moduloAsignado: perfil?.modulo_asignado }))
    return NextResponse.json({ error: "SOLO_ADMIN", mensaje: 'No tiene permiso para crear productos. Use "Solicitar nuevo producto maestro".' }, { status: 403 });

  // Mismo nombre normalizado o alias: no se crea, se sugiere el existente
  const { data: idExistente, error: eExiste } = await sb.rpc("producto_de_nombre", { nombre: norm });
  if (eExiste) return NextResponse.json(faltaCatalogo(eExiste) ? SIN_CATALOGO : { error: eExiste.message }, { status: faltaCatalogo(eExiste) ? 501 : 400 });
  if (idExistente) {
    const { data: existente } = await sb.from("productos_maestro").select("id, sku, nombre_display, nombre_normalizado, unidad").eq("id", idExistente).maybeSingle();
    return NextResponse.json(
      {
        error: "PRODUCTO_YA_EXISTE",
        sugerencia: existente,
        mensaje: `Ya existe como ${existente?.nombre_display ?? norm} (${existente?.sku ?? "-"}). Use ese producto para todos los almacenes.`,
      },
      { status: 409 }
    );
  }

  // Misma función y medidas con otro nombre (Williams 2026-12-28): no se crea, aunque se fuerce.
  const { data: catalogo, error: eCatalogo } = await sb.from("productos_maestro").select("id, sku, nombre_display, nombre_normalizado, descripcion, marca, categoria, unidad, activo").range(0, 9999);
  if (eCatalogo) return NextResponse.json(faltaCatalogo(eCatalogo) ? SIN_CATALOGO : { error: eCatalogo.message }, { status: faltaCatalogo(eCatalogo) ? 501 : 400 });
  const igual = buscarFuncionSimilar({ nombre, descripcion: txt(b.descripcion), marca: txt(b.marca), categoria: txt(b.categoria), unidad: txt(b.unidad) || "UND" }, catalogo ?? []).find((x) => x.resultado.nivel === "EQUIVALENTE");
  if (igual)
    return NextResponse.json(
      {
        error: "PRODUCTO_EQUIVALENTE",
        sugerencia: igual.producto,
        mensaje: `No se crea: ya existe ${igual.producto.nombre_display} (${igual.producto.sku}) con la misma función${igual.resultado.motivos.length > 1 ? ` (${igual.resultado.motivos.slice(1).join("; ")})` : ""}. Use ese producto; no se registra el mismo artículo con otro nombre.`,
      },
      { status: 409 }
    );

  // Parecido > 80 %: "¿Quisiste decir…?"
  if (b.forzar !== true) {
    const { data: similares } = await sb.rpc("productos_similares", { nombre: norm, umbral: UMBRAL_DUPLICADO });
    const top = ((similares ?? []) as Similar[]).filter((s) => s.similitud >= UMBRAL_DUPLICADO)[0];
    if (top)
      return NextResponse.json(
        { error: "PRODUCTO_SIMILAR", sugerencia: top, mensaje: `¿Quisiste decir ${top.nombre_display} (${top.sku})? Parecido ${Math.round(top.similitud * 100)} %.` },
        { status: 409 }
      );
  }

  if (alta) {
    const { data, error } = await sb.rpc("crear_producto_sede", {
      p_nombre: nombre,
      p_unidad: txt(b.unidad) || "UND",
      p_marca: txt(b.marca) || null,
      p_categoria: txt(b.categoria) || null,
      p_descripcion: txt(b.descripcion) || null,
      p_fecha: alta.fecha,
      p_moneda: alta.moneda === "USD" ? "USD" : "PEN",
      p_precio_compra: Number(alta.precioCompra),
      p_precio_venta: Number(alta.precioVenta),
      p_motivo: txt(alta.motivo),
      p_factura: txt(alta.factura),
      p_proveedor_ruc: txt(alta.proveedorRuc) || null,
      p_proveedor: txt(alta.proveedor) || null,
      p_adjunto_ref: txt(alta.adjuntoRef) || null,
      p_adjunto_nombre: txt(alta.adjuntoNombre) || null,
      p_sede: txt(b.sedeId) || null,
    });
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883")
        return NextResponse.json({ error: "SIN_SQL", mensaje: "Falta correr en Supabase el SQL 20270127_secocha_productos_puente_chat.sql." }, { status: 501 });
      if (/PRODUCTO_YA_EXISTE/.test(error.message)) return NextResponse.json({ error: "PRODUCTO_YA_EXISTE", mensaje: error.message.replace(/^PRODUCTO_YA_EXISTE:\s*/, "") }, { status: 409 });
      return NextResponse.json({ error: error.code === "42501" ? "SOLO_ADMIN" : "ERROR", mensaje: error.message }, { status: error.code === "42501" ? 403 : 400 });
    }
    return NextResponse.json({ producto: data }, { status: 201 });
  }

  const { data, error } = await sb.rpc("crear_producto_maestro", {
    p_nombre: nombre,
    p_unidad: txt(b.unidad) || "UND",
    p_marca: txt(b.marca) || null,
    p_categoria: txt(b.categoria) || null,
    p_descripcion: txt(b.descripcion) || null,
    p_solicitud: txt(b.solicitudId) || null,
  });
  if (error) {
    if (/PRODUCTO_YA_EXISTE/.test(error.message)) return NextResponse.json({ error: "PRODUCTO_YA_EXISTE", mensaje: error.message.replace(/^PRODUCTO_YA_EXISTE:\s*/, "") }, { status: 409 });
    return NextResponse.json({ error: error.code === "42501" ? "SOLO_ADMIN" : "ERROR", mensaje: error.message }, { status: error.code === "42501" ? 403 : 400 });
  }
  return NextResponse.json({ producto: data }, { status: 201 });
}
