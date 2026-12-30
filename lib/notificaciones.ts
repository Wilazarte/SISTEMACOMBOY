"use client";

// =====================================================================
// Campana de notificaciones: se calculan en vivo desde la caché
// sincronizada con Supabase (lib/storage.ts), según los módulos que ve
// cada usuario. Las "vistas" se guardan en sus preferencias (lib/preferencias.ts).
// =====================================================================

import { useMemo } from "react";
import { RUTA_SUCURSAL, puedeAbrir, puedeVer, rolesDe, type Sesion } from "./auth";
import { getEquipos } from "./equipos";
import { mantenimientosPendientes, normalizarActivo, type Activo } from "./activos";
import { KEYS, bajoMinimo, enSucursal, fechaPE, hoy, soles, useStore } from "./storage";
import type { Factura, OrdenDespacho, Requerimiento, StockItem } from "./types";
import { useCatalogo } from "./productos";
import { puedeCrearProductos } from "./productos-modelos";
import type { CierreCaja, Derivacion, ReqSucursal, StockLocal, Traslado, VentaSucursal } from "./sucursal-modelos";
import { avisoOD, odsNuevas } from "./ventas";
import { avisosExpedientes, useExpedientes } from "./expedientes";
import { veExpedientes } from "./modulosERP";
import { perfilPlanta, rutaDeSuArea } from "./permisosPlanta";
import { reqsConAviso, useNotifFlujo } from "./notificacionesFlujo";

/**
 * Avisos de TODOS los módulos del usuario (decisión de Williams 2026-12-30): la campana y el INICIO muestran los avisos
 * de su módulo principal y de sus módulos adicionales (perfiles.roles_extra). Espejo SQL: 20270308.
 */
export function sesionModuloPrincipal(sesion: Sesion | null): Sesion | null {
  return sesion;
}

export type TipoNotif = "despacho" | "requerimiento" | "factura" | "qc" | "stock" | "sucursal" | "producto" | "expediente" | "activo";

export interface Notificacion {
  /** Identifica el aviso para marcarlo como visto; cambia si cambia su contenido. */
  clave: string;
  tipo: TipoNotif;
  titulo: string;
  detalle: string;
  modulo: string;
  href: string;
  /** Para ordenar: más urgente primero. */
  prioridad: number;
}

/** Facturas por pagar que vencen dentro de estos días. */
export const DIAS_AVISO_FACTURA = 3;
/** Stock crítico: menos de estas unidades. */
export const STOCK_AVISO = 10;

const DIA = 86_400_000;
const diasHasta = (fecha: string, desde: string) => Math.round((new Date(`${fecha}T12:00:00`).getTime() - new Date(`${desde}T12:00:00`).getTime()) / DIA);

export function useNotificaciones(sesionCompleta: Sesion | null): Notificacion[] {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sesion = useMemo(() => sesionModuloPrincipal(sesionCompleta), [sesionCompleta]);
  // Solo las claves de los avisos que este usuario ve (no se descargan las de otros módulos)
  const ve = (ruta: string) => !!sesion && puedeVer(sesion, ruta);
  const veAlmacen = ve("/dashboard/almacen");
  const ods = useStore<OrdenDespacho[]>(KEYS.DESPACHOS, [], veAlmacen && ["creador", "almacen"].includes(sesion?.rol ?? ""));
  const reqs = useStore<Requerimiento[]>(KEYS.REQS_PENDIENTES, [], ve("/dashboard/compras") || ve("/dashboard/almacen"));
  const facturas = useStore<Factura[]>(KEYS.FACTURAS, [], ve("/dashboard/compras"));
  const stock = useStore<StockItem[]>(KEYS.STOCK, [], veAlmacen);
  const equiposRaw = useStore<unknown[]>(KEYS.EQUIPOS, [], veAlmacen || ve("/dashboard/ventas"));
  // Sucursal Beta: cada rol descarga solo lo que le avisa
  const rol = sesion?.rol ?? "";
  const veSuc = ve(RUTA_SUCURSAL);
  const opera = veSuc && ["creador", "sucursal"].includes(rol);
  // REQ-SEC y ventas derivadas de Secocha: solo a Ventas Arequipa (bandeja "Requerimientos de Secocha")
  // En modo Secocha no hay bandeja "Requerimientos de Secocha" (Williams 2026-11-22)
  const veSecVentas = ve("/dashboard/ventas") && !enSucursal();
  // REQ de Secocha al Almacén de Arequipa: aviso al Almacén de Arequipa y la respuesta a Secocha
  const reqsAqp = useStore<Requerimiento[]>(KEYS.REQS_SECOCHA_AQP, [], veAlmacen);
  const derivaciones = useStore<Derivacion[]>(KEYS.SUC_DERIVACIONES, [], veSecVentas);
  const reqsSec = useStore<ReqSucursal[]>(KEYS.SUC_REQS, [], veSecVentas);
  const traslados = useStore<Traslado[]>(KEYS.SUC_TRASLADOS, [], opera);
  const ventasSuc = useStore<VentaSucursal[]>(KEYS.SUC_VENTAS, [], opera);
  const stockSuc = useStore<StockLocal[]>(KEYS.SUC_STOCK, [], opera);
  const cierres = useStore<CierreCaja[]>(KEYS.SUC_CIERRES, [], veSuc && ["creador", "tesoreria"].includes(rol));
  const { solicitudes } = useCatalogo();
  // Activos de la empresa (Finanzas › Contabilidad): mantenimientos vencidos o por vencer
  const activos = useStore<Activo[]>(KEYS.ACTIVOS, [], ve("/dashboard/contable"));
  // Expedientes 26W: cada área recibe solo el aviso de su fase (Gerencia no opera)
  const perfil = perfilPlanta(sesion);
  const exp = useExpedientes(!!perfil && perfil !== "gerencia");
  // Con la tabla notificaciones (SQL 20261107) los pasos del flujo los avisa la base: aquí queda solo "plazo vencido"
  const flujo = useNotifFlujo(!!perfil && perfil !== "gerencia");

  return useMemo(() => {
    if (!sesion) return [];
    const out: Notificacion[] = [];
    const ve = (ruta: string) => puedeVer(sesion, ruta);
    const hoyStr = hoy();

    // Órdenes de despacho nuevas (Ventas → Almacén)
    if (ve("/dashboard/almacen") && ["creador", "almacen"].includes(sesion.rol))
      for (const o of odsNuevas(ods))
        out.push({ clave: `od:${o.id}`, tipo: "despacho", titulo: `Nueva orden de despacho ${o.numero}`, detalle: avisoOD(o), modulo: "Almacén", href: "/dashboard/almacen?tab=despacho", prioridad: 1 });

    // Secocha › Almacén -> Almacén de Arequipa (Williams 2026-11-22)
    if (ve("/dashboard/almacen")) {
      if (!enSucursal()) {
        for (const r of reqsAqp.filter((x) => x.estado === "PENDIENTE"))
          out.push({
            clave: `reqaqp:${r.id}:${r.historial.length}`,
            tipo: "requerimiento",
            titulo: `${r.numero} de Secocha para Almacén`,
            detalle: `${r.sede} · ${r.solicitante} · ${r.items.length} producto(s)`,
            modulo: "Secocha → Almacén Arequipa",
            href: "/dashboard/almacen?tab=secocha",
            prioridad: 1,
          });
      } else {
        for (const r of reqsAqp.filter((x) => x.estado === "OBSERVADO"))
          out.push({
            clave: `reqaqp:${r.id}:${r.historial.length}`,
            tipo: "requerimiento",
            titulo: `${r.numero} observado por Almacén Arequipa`,
            detalle: r.observacion ?? `${r.items.length} producto(s)`,
            modulo: "Almacén Arequipa → Secocha",
            href: "/dashboard/almacen?tab=lista",
            prioridad: 1,
          });
      }
    }

    // Secocha -> Ventas Arequipa: REQ-SEC y ventas derivadas por aceptar (crean la Nota de Pedido)
    if (veSecVentas) {
      for (const r of reqsSec.filter((x) => x.estado === "enviado" || x.estado === "aprobado"))
        out.push({
          clave: `reqsec:${r.id}`,
          tipo: "requerimiento",
          titulo: `Requerimiento ${r.numero} de Secocha`,
          detalle: `${r.solicitante || r.creadoPor} · ${r.items.length} producto(s) · aceptar para crear la nota de pedido`,
          modulo: "Ventas · Requerimientos de Secocha",
          href: "/dashboard/ventas?tab=secocha",
          prioridad: 1,
        });
      for (const d of derivaciones.filter((x) => x.estado === "pendiente" || x.estado === "en-preparacion"))
        out.push({
          clave: `der:${d.id}`,
          tipo: "despacho",
          titulo: `Venta ${d.ventaNumero} derivada de ${d.sucursal}`,
          detalle: `${d.cliente} · aceptar para crear la nota de pedido`,
          modulo: "Ventas · Requerimientos de Secocha",
          href: "/dashboard/ventas?tab=secocha",
          prioridad: 1,
        });
    }

    if (ve("/dashboard/compras")) {
      // Requerimientos de Almacén por revisar (los que ya avisó la base, SQL 20261117, no se repiten)
      const conAviso = reqsConAviso(flujo.items);
      // Los revisa Logística: Tesorería y Planilla ya no los reciben (Williams 2026-12-30)
      const deLogistica = rolesDe(sesion).includes("logistica") || perfilPlanta(sesion) === "soporte";
      for (const r of reqs.filter((x) => deLogistica && x.origen !== "SUCURSAL" && !conAviso.has(x.id)))
        out.push({ clave: `req:${r.id}`, tipo: "requerimiento", titulo: `${r.numero} de Almacén por revisar`, detalle: `${r.sede} · ${r.solicitante} · ${r.items.length} producto(s)`, modulo: "Almacén → Logística", href: "/dashboard/compras?tab=nuevos", prioridad: 2 });
      // Facturas por pagar que vencen en los próximos días
      for (const f of puedeAbrir(sesion, "/dashboard/compras?tab=facturas") ? facturas : []) {
        if (f.estadoPago !== "POR_PAGAR" || !f.fechaVencimiento) continue;
        const d = diasHasta(f.fechaVencimiento.slice(0, 10), hoyStr);
        if (d < 0 || d > DIAS_AVISO_FACTURA) continue;
        out.push({
          clave: `fac:${f.id}:${f.fechaVencimiento}`,
          tipo: "factura",
          titulo: `Factura ${f.numero} ${d === 0 ? "vence hoy" : d === 1 ? "vence mañana" : `vence en ${d} días`}`,
          detalle: `${f.proveedor} · ${soles(f.total)}`,
          modulo: "Tesorería",
          href: "/dashboard/compras?tab=facturas",
          prioridad: d === 0 ? 0 : 3,
        });
      }
    }

    // Equipos con QC aprobado en almacén, aún sin vender / facturar
    if (ve("/dashboard/ventas") || ve("/dashboard/almacen")) {
      const listos = getEquipos().filter((e) => e.qc_aprobado && e.estado === "DISPONIBLE");
      if (listos.length)
        out.push({
          clave: `qc:${listos.length}:${listos.map((e) => e.id).sort().pop()}`,
          tipo: "qc",
          titulo: `${listos.length} equipo(s) con QC aprobado pendientes de facturación`,
          detalle: listos.slice(0, 3).map((e) => `${e.tipo_equipo} ${e.codigo_chasis}`).join(" · ") + (listos.length > 3 ? " …" : ""),
          modulo: "Producción / Ventas",
          href: ve("/dashboard/ventas") ? "/dashboard/ventas?tab=notas" : "/dashboard/almacen?tab=stock",
          prioridad: 4,
        });
    }

    // Stock crítico
    if (ve("/dashboard/almacen")) {
      // Con mínimo definido (Stock mínimo, fase 3) manda el mínimo; sin mínimo, el aviso general de menos de STOCK_AVISO
      const criticos = stock.filter((s) => ((s.minimo ?? 0) > 0 ? bajoMinimo(s) : s.cantidad < STOCK_AVISO)).sort((a, b) => a.cantidad - b.cantidad);
      const conMin = criticos.filter((s) => (s.minimo ?? 0) > 0).length;
      if (criticos.length)
        out.push({
          clave: `stock:${criticos.length}:${criticos.reduce((a, s) => a + s.cantidad, 0)}`,
          tipo: "stock",
          titulo: conMin ? `${conMin} producto(s) en su stock mínimo${criticos.length > conMin ? ` y ${criticos.length - conMin} con menos de ${STOCK_AVISO}` : ""}` : `${criticos.length} ítem(s) con stock menor a ${STOCK_AVISO}`,
          detalle: criticos.slice(0, 3).map((s) => `${s.nombre} (${s.cantidad})`).join(" · ") + (criticos.length > 3 ? " …" : ""),
          modulo: "Almacén",
          href: conMin ? "/almacen/stock-minimo" : "/dashboard/almacen?tab=stock",
          prioridad: 5,
        });
    }

    // Sucursal Beta (cada derivación / OT / venta / cierre una sola vez: la clave es su id)
    if (veSuc) {
      const S = RUTA_SUCURSAL; // sistema aparte: el aviso abre /sucursal
      if (["creador", "sucursal"].includes(sesion.rol)) {
        for (const t of traslados.filter((x) => x.estado === "en-camino"))
          out.push({ clave: `ot:${t.id}`, tipo: "sucursal", titulo: `${t.codigo} en camino`, detalle: `Guía ${t.guiaRemision} · ${t.productos.length} producto(s)`, modulo: "Secocha", href: `${S}?tab=traslados`, prioridad: 2 });
        for (const v of ventasSuc.filter((x) => x.estado === "registrada"))
          out.push({ clave: `vta:${v.id}`, tipo: "sucursal", titulo: `${v.numero} por entregar`, detalle: `${v.cliente} · ${soles(v.total)}`, modulo: "Secocha", href: `${S}?tab=entregar-producto`, prioridad: 3 });
        const bajos = stockSuc.filter((s) => s.stock < s.minimo);
        if (bajos.length)
          out.push({ clave: `stsuc:${bajos.map((s) => `${s.id}:${s.stock}`).join(",")}`, tipo: "sucursal", titulo: `${bajos.length} producto(s) bajo el mínimo`, detalle: bajos.slice(0, 3).map((s) => `${s.producto} (${s.stock})`).join(" · "), modulo: "Secocha", href: `${S}?tab=stock-local`, prioridad: 5 });
      }
      if (["creador", "tesoreria"].includes(sesion.rol))
        for (const c of cierres.filter((x) => x.estado === "enviado"))
          out.push({ clave: `cc:${c.id}`, tipo: "sucursal", titulo: `Cierre de caja ${c.numero} por recibir`, detalle: `Saldo ${soles(c.saldoFinal)} · ${fechaPE(c.fecha)}`, modulo: "Secocha → Tesorería", href: `${S}?tab=caja-chica`, prioridad: 3 });
    }

    // Catálogo maestro: solicitudes de producto nuevo (administrador) y respuesta a quien la pidió
    for (const s of solicitudes) {
      if (s.estado === "pendiente" && puedeCrearProductos(sesion))
        out.push({ clave: `sol:${s.id}`, tipo: "producto", titulo: `Producto nuevo solicitado: ${s.nombre}`, detalle: `${s.unidad}${s.modulo ? ` · ${s.modulo}` : ""}${s.solicitado_usuario ? ` · ${s.solicitado_usuario}` : ""}`, modulo: "Catálogo de productos", href: "/dashboard/ventas?tab=productos&sub=solicitudes", prioridad: 2 });
      else if (s.estado !== "pendiente" && !puedeCrearProductos(sesion) && s.solicitado_usuario === sesion.usuario)
        out.push({ clave: `solr:${s.id}:${s.estado}`, tipo: "producto", titulo: `Solicitud ${s.estado}: ${s.nombre}`, detalle: s.respuesta ?? (s.estado === "aprobada" ? "Ya está en el catálogo" : "Revise con el administrador"), modulo: "Catálogo de productos", href: puedeVer(sesion, "/dashboard/ventas") ? "/dashboard/ventas?tab=productos&sub=solicitudes" : "/dashboard", prioridad: 6 });
    }

    if (veExpedientes(sesion)) out.push(...avisosExpedientes(perfil, exp).filter((a) => !flujo.disponible || a.clave.includes(":vencido:")));

    // Mantenimiento de activos: un aviso por activo (la clave cambia cuando se reprograma)
    if (ve("/dashboard/contable") && rutaDeSuArea(sesion, "/dashboard/contable?tab=activos"))
      for (const { activo: a, estado, dias } of mantenimientosPendientes(activos.map(normalizarActivo)))
        out.push({
          clave: `act:${a.id}:${a.proximoMantenimiento}`,
          tipo: "activo",
          titulo: `Mantenimiento de ${a.codigo} ${estado === "VENCIDO" ? `vencido hace ${-dias} día(s)` : dias === 0 ? "toca hoy" : `en ${dias} día(s)`}`,
          detalle: `${a.nombre} · ${a.sede}${a.responsable ? ` · ${a.responsable}` : ""}`,
          modulo: "Contabilidad · Activos",
          href: "/dashboard/contable?tab=activos",
          prioridad: estado === "VENCIDO" ? 2 : 4,
        });

    return out.sort((a, b) => a.prioridad - b.prioridad);
    // equiposRaw: getEquipos() lee la misma caché; se usa para recalcular cuando cambia
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesion, ods, reqs, reqsAqp, facturas, stock, equiposRaw, derivaciones, reqsSec, traslados, ventasSuc, stockSuc, cierres, solicitudes, activos, exp, perfil, flujo.disponible, flujo.items]);
}
