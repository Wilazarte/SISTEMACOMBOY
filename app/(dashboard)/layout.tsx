"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowLeftRight, CloudUpload, Eye, Loader2, MapPin, Search, ShieldAlert } from "lucide-react";
import { EV_PESTANA, Kbd, Toaster, toast, type PestanaActiva } from "@/components/ui";
import { VisorPDF } from "@/components/VisorPDF";
import { DocViewerHost, abrirDoc, type DocRef } from "@/components/doc-viewer";
import { ObservacionesGerencia } from "@/components/ObservacionesGerencia";
import PantallaCargaNavidad from "@/components/PantallaCargaNavidad";
import { CommandPalette, IconoDoc, type Comando } from "@/components/shell/CommandPalette";
import { useIr } from "@/components/shell/ir";
import { accionesDe, hrefSub, moduloDe, navDe } from "@/components/shell/nav";
import { ModuloContenido, ModuloLayout, SEDE_PLANTA_PRINCIPAL } from "@/components/layout/ModuloLayout";
import { BarraAccesos } from "@/components/inicio/BarraAccesos";
import { NavegacionERP, type MigaERP } from "@/components/NavegacionERP";
import { DatalistCatalogo } from "@/components/productos/ProductoInput";
import { detenerCatalogo, iniciarCatalogo } from "@/lib/productos";
import { cargarSedes, elegirSedeErp, esUsuarioDeSede, getSedeActual, olvidarSedes, useSedes } from "@/lib/sedes";
import { RUTA_GERENCIA, RUTA_SUCURSAL, inicioDe, soloSecocha, logout, logoutTodos, puedeVer, useSesion, veTesoreria } from "@/lib/auth";
import { RUTA_NO_AUTORIZADO, esAdminSede, homeAsignado, homePlantaDe, isAdmin } from "@/lib/permisosPlanta";
import { homesDe } from "@/lib/permisos";
import { RUTA_INICIO, TITULO_INICIO, buscarAccion, esModuloInicio, esRutaProduccion, nivelDeRuta, type ModuloInicio } from "@/lib/inicioModulos";
import { registrarNavegador } from "@/lib/navegacion";
import { contarDatosLocales, subirDatosLocales } from "@/lib/migracion";
import { useNotificaciones } from "@/lib/notificaciones";
import { limpiarPrefs, usePrefs } from "@/lib/preferencias";
import { KEYS, detenerDatos, enSucursal, getCotizaciones, getFacturas, getGuias, getOrdenes, getPendientes, getProcesados, useDatos, useStore } from "@/lib/storage";
import type { OrdenDespacho } from "@/lib/types";
import { avisoOD, getDespachos, odsNuevas } from "@/lib/ventas";

interface Resultado extends DocRef {
  numero: string;
  detalle: string;
  estado: string;
}

function buscar(q: string): Resultado[] {
  const t = q.trim().toUpperCase();
  if (t.length < 2) return [];
  const out: Resultado[] = [];
  const reqs = [...getPendientes(), ...getProcesados()];
  reqs.forEach((r) => out.push({ tipo: "REQ", id: r.id, numero: r.numero, detalle: `${r.sede} · ${r.solicitante}`, estado: r.estado }));
  getCotizaciones().forEach((c) => out.push({ tipo: "COTI", id: c.id, numero: `COT ${c.numero}`, detalle: `${c.proveedor} · ${c.reqNumero}`, estado: c.estado }));
  getOrdenes().forEach((o) => out.push({ tipo: "OC", id: o.id, numero: o.numero, detalle: `${o.proveedor} · ${o.reqNumero}`, estado: o.estado }));
  getFacturas().forEach((f) => out.push({ tipo: "FACTURA", id: f.id, numero: f.numero, detalle: `${f.proveedor} · ${f.ocNumero}`, estado: f.estadoPago }));
  getGuias().forEach((g) => out.push({ tipo: "GUIA", id: g.id, numero: `GUÍA ${g.numero}`, detalle: `${g.facturaNumero} · ${g.ocNumero}`, estado: g.estado }));
  return out.filter((r) => `${r.numero} ${r.detalle}`.toUpperCase().includes(t)).slice(0, 12);
}

/** Título centrado del encabezado: MODULO <nombre> (Inventario = Almacén, Reportes = Contable). */
const NOMBRE_MODULO: [string, string][] = [
  ["/dashboard/compras", "TESORERIA"],
  ["/dashboard/ventas", "VENTAS"],
  ["/dashboard/almacen", "INVENTARIO"],
  ["/dashboard/contable", "REPORTES"],
  ["/dashboard/produccion", "PRODUCCION"],
  ["/dashboard/creador", "CREADOR"],
  ["/gerencia", "GERENCIA"],
  ["/logistica", "LOGISTICA"],
  ["/almacen", "ALMACEN"],
  ["/finanzas", "TESORERIA"],
  ["/contabilidad", "CONTABILIDAD"],
  ["/planilla", "PLANILLA"],
  ["/produccion", "PRODUCCION"],
  ["/ventas", "VENTAS"],
  ["/erp", "EXPEDIENTES"],
  ["/documentos", "GESTION DOCUMENTARIA"],
  ["/configuracion", "CONFIGURACION"],
  ["/no-autorizado", "NO AUTORIZADO"],
];

/**
 * Pestaña de una acción del INICIO (ERP v3.0): ?pestana=<módulo> (la pone /{modulo}/{accion}) o una sub-ruta de
 * la home de un módulo (/logistica/agencias, /almacen/panel…). Da el título de la ruta INICIO > MÓDULO > pantalla.
 */
function pestanaDe(path: string, search: string): { modulo: ModuloInicio; titulo?: string } | null {
  const q = new URLSearchParams(search);
  const p = q.get("pestana");
  let modulo: ModuloInicio | null = esModuloInicio(p) ? p : null;
  let slug = q.get("accion");
  if (!modulo) {
    const home = homePlantaDe(path);
    const m = (Object.keys(RUTA_INICIO) as ModuloInicio[]).find((k) => RUTA_INICIO[k] === home);
    if (!m || path === home) return null;
    modulo = m;
    slug = path.slice(home!.length + 1).split("/")[0];
  }
  return { modulo, titulo: slug ? buscarAccion(modulo, slug)?.label : undefined };
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const ir = useIr();
  const { sesion, listo } = useSesion();
  // Solo lectura por submódulo (Soporte › Accesos): la pantalla se muestra pero no se puede cambiar
  const [queryUrl, setQueryUrl] = useState("");
  useEffect(() => {
    const leer = () => setQueryUrl(window.location.search);
    leer();
    window.addEventListener("popstate", leer);
    return () => window.removeEventListener("popstate", leer);
  }, [path]);
  const soloLectura = nivelDeRuta(sesion, path ?? "", queryUrl) === "lectura";
  const datos = useDatos(!!sesion);
  const prefs = usePrefs();
  const notifs = useNotificaciones(sesion);
  // Solo Almacén / creador reciben el aviso de órdenes de despacho: los demás no descargan esa clave
  const ods = useStore<OrdenDespacho[]>(KEYS.DESPACHOS, [], ["creador", "almacen"].includes(sesion?.rol ?? ""));
  const [paleta, setPaleta] = useState(false);
  const [pestana, setPestana] = useState<PestanaActiva | null>(null);
  const [locales, setLocales] = useState(0);
  const [subiendo, setSubiendo] = useState(false);
  // Pestaña de una acción del INICIO (se lee de la URL al cambiar de ruta)
  const [pestanaAccion, setPestanaAccion] = useState<ReturnType<typeof pestanaDe>>(null);
  const [busqueda, setBusqueda] = useState("");
  useEffect(() => {
    setPestanaAccion(pestanaDe(path, window.location.search));
    setBusqueda(window.location.search);
  }, [path]);
  // Todos los botones del ERP navegan en esta misma ventana (lib/navegacion: irA)
  useEffect(() => registrarNavegador(ir), [ir]);

  useEffect(() => {
    if (listo && !sesion) {
      void detenerDatos();
      router.replace("/login");
    }
    // Usuario solo de Secocha (modulos = ["/secocha"]): no usa el ERP
    if (soloSecocha(sesion)) router.replace(RUTA_SUCURSAL);
  }, [listo, sesion, router]);

  // Sede del ERP: Arequipa (oculta lo de Secocha) o, para los usuarios de Secocha y SOPORTE que la elige,
  // el MISMO ERP en modo Secocha (solo datos y numeración de Secocha). lib/sedes cargarSedes + lib/storage fijarVistaSede
  const usaErp = !!sesion && !soloSecocha(sesion);
  const sedes = useSedes();
  useEffect(() => {
    if (usaErp) void cargarSedes("central");
  }, [usaErp]);
  const modoSecocha = sedes.listo && enSucursal();

  // RBAC de la planta: la home de otro perfil (ej. Almacén entrando a /finanzas) va a /no-autorizado.
  // GERENCIA (visor) entra siempre por /gerencia.
  useEffect(() => {
    if (sesion?.rol === "gerencia" && path === "/dashboard") router.replace(RUTA_GERENCIA);
    else if (sesion && homePlantaDe(path) && !puedeVer(sesion, path)) router.replace(RUTA_NO_AUTORIZADO);
  }, [sesion, path, router]);

  // Almacén: aviso con detalle cuando Ventas genera una orden de despacho (en vivo)
  const odsAvisadas = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!sesion || !datos.listo || !["creador", "almacen"].includes(sesion.rol)) return;
    const nuevas = odsNuevas(ods);
    if (odsAvisadas.current === null) {
      odsAvisadas.current = new Set(nuevas.map((o) => o.id)); // las que ya había al entrar: solo la campana
      return;
    }
    for (const o of nuevas)
      if (!odsAvisadas.current.has(o.id)) {
        odsAvisadas.current.add(o.id);
        // Solo si Supabase la guardó: si la rechaza, la caché vuelve atrás y no se avisa
        setTimeout(() => {
          if (odsNuevas(getDespachos()).some((x) => x.id === o.id)) toast(`Nueva orden de despacho: ${avisoOD(o)}`);
        }, 2500);
      }
  }, [ods, sesion, datos.listo]);

  // Catálogo maestro de productos: uno solo para todos los almacenes (lib/productos.ts)
  useEffect(() => {
    if (sesion) void iniciarCatalogo();
  }, [sesion]);

  useEffect(() => {
    if (datos.listo && sesion?.rol === "creador") setLocales(contarDatosLocales());
  }, [datos.listo, sesion]);

  // Pestaña abierta en la página (ruta del encabezado y submenú activo)
  useEffect(() => {
    const on = (e: Event) => setPestana((e as CustomEvent<PestanaActiva>).detail);
    window.addEventListener(EV_PESTANA, on);
    return () => window.removeEventListener(EV_PESTANA, on);
  }, []);
  const tabActiva = pestana && pestana.ruta === path ? pestana : null;

  const acciones = useMemo(() => (sesion ? accionesDe(sesion) : []), [sesion]);

  // Atajos de teclado: Ctrl+K / "/" buscador, N P R G acciones
  useEffect(() => {
    if (!sesion) return;
    const tecla = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaleta((p) => !p);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable='true']") || document.querySelector("[role='dialog']")) return;
      const k = e.key.toUpperCase();
      if (e.key === "/") {
        e.preventDefault();
        setPaleta(true);
      } else {
        const a = acciones.find((x) => x.tecla === k);
        if (a) {
          e.preventDefault();
          ir(a.href);
        }
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [sesion, acciones, ir]);

  const veCompras = sesion ? puedeVer(sesion, "/dashboard/compras") : false;
  const buscador = !!sesion && (veCompras || puedeVer(sesion, "/dashboard/almacen"));

  const comandos = useMemo<Comando[]>(() => {
    if (!sesion) return [];
    const nav = navDe(sesion);
    return [
      ...acciones.map((a) => ({ id: a.id, grupo: "Acciones", label: a.label, detalle: a.detalle, icon: a.icon, teclas: [a.tecla], run: () => ir(a.href) })),
      ...nav.map((n) => ({ id: n.href, grupo: "Ir a", label: n.label, detalle: n.subs.map((s) => s.label).slice(0, 4).join(" · "), icon: n.icon, run: () => ir(n.href) })),
      ...nav.flatMap((n) => n.subs.map((s) => ({ id: `${n.href}-${s.label}`, grupo: "Secciones", label: s.label, detalle: n.label, icon: n.icon, run: () => ir(hrefSub(n, s)) }))),
    ];
  }, [sesion, acciones, ir]);

  const documentos = useCallback(
    (q: string): Comando[] =>
      buscador
        ? buscar(q).map((r) => ({ id: r.tipo + r.id, grupo: "Documentos", label: r.numero, detalle: `${r.tipo} · ${r.detalle}`, estado: r.estado, icon: IconoDoc, run: () => abrirDoc({ tipo: r.tipo, id: r.id }) }))
        : [],
    [buscador]
  );

  const salir = async () => {
    await detenerDatos();
    await detenerCatalogo();
    olvidarSedes();
    await logout();
    limpiarPrefs();
    router.replace("/login");
  };

  const salirTodos = async () => {
    if (!confirm("Se cerrará la sesión en TODOS los dispositivos donde esté abierta esta cuenta. ¿Continuar?")) return;
    await detenerDatos();
    await detenerCatalogo();
    olvidarSedes();
    await logoutTodos();
    limpiarPrefs();
    router.replace("/login");
  };

  // Se espera la sede: un usuario de Secocha no debe numerar ni grabar antes de quedar en modo Secocha
  if (!listo || !sesion || (!datos.listo && !datos.error) || (usaErp && !sedes.listo))
    return <PantallaCargaNavidad texto={sesion ? "Cargando datos…" : "Verificando sesión…"} />;

  if (datos.error)
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
        <div className="max-w-md animate-emerger rounded-2xl border border-plomo-200 bg-surface p-8 text-center shadow-pop">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rojo-soft text-rojo">
            <AlertTriangle size={24} />
          </span>
          <h1 className="mt-4 text-lg font-semibold text-fg">No se pudieron cargar los datos</h1>
          <p className="mt-1 text-sm text-plomo-600">{datos.error}</p>
          <div className="mt-6 flex justify-center gap-2">
            <button onClick={() => window.dispatchEvent(new Event("erp:reintentar"))} className="rounded-lg bg-corp px-5 py-2 text-[13px] font-medium text-white shadow-rojo hover:bg-vino-900">
              Reintentar
            </button>
            <button onClick={salir} className="rounded-lg border border-plomo-200 bg-surface px-5 py-2 text-[13px] font-medium text-fg hover:bg-plomo-50">
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>
    );

  const subirLocales = async () => {
    if (!confirm(`Se subirán a Supabase ${locales} registro(s) guardados en este navegador (sin duplicar los que ya existen). ¿Continuar?`)) return;
    setSubiendo(true);
    try {
      const n = await subirDatosLocales();
      toast(`Datos subidos: ${n} registro(s) nuevo(s). Ya se ven en todas las PCs.`);
      setLocales(0);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSubiendo(false);
    }
  };

  // Secocha solo vende: sin Producción ni OP / expedientes 26W (Williams 2026-11-17)
  const permitido = modoSecocha && esRutaProduccion(path) ? false : path === "/dashboard/compras" ? veTesoreria(sesion) : puedeVer(sesion, path);
  const actual = moduloDe(path);
  const modulo = actual && actual.href !== "/dashboard" ? actual.href : undefined;
  const enPlanilla = path.startsWith("/dashboard/planilla") || (path === "/dashboard/compras" && tabActiva?.id === "planilla");
  const nombreModulo = enPlanilla ? "PLANILLA" : (NOMBRE_MODULO.find(([r]) => path === r || path.startsWith(`${r}/`))?.[1] ?? (path === "/dashboard" && isAdmin(sesion) ? "SOPORTE" : "DASHBOARD"));

  // Barra NavegacionERP (atrás / adelante / INICIO > MÓDULO > pantalla) en todas las pantallas menos los INICIO
  const esInicio = Object.values(RUTA_INICIO).includes(path) && !(path === "/dashboard" && new URLSearchParams(busqueda).has("vista"));
  const moduloNav: ModuloInicio | null =
    pestanaAccion?.modulo ??
    (() => {
      const deRuta = homePlantaDe(path);
      // Pantalla de otro módulo que este usuario comparte (p. ej. Almacén en /logistica/transferencias): su propia barra
      const homes = homesDe(sesion);
      const home = deRuta && (homes.length === 0 || homes.includes(deRuta)) ? deRuta : homeAsignado(sesion);
      const m = (Object.keys(RUTA_INICIO) as ModuloInicio[]).find((k) => RUTA_INICIO[k] === home);
      // Administrador de Secocha (no es SOPORTE): su barra de Secocha en todas las pantallas (Williams 2026-12-08)
      return m ?? (isAdmin(sesion) ? "soporte" : esAdminSede(sesion) ? "ventas" : null);
    })();
  const pantalla = pestanaAccion?.titulo ?? tabActiva?.label ?? nombreModulo.charAt(0) + nombreModulo.slice(1).toLowerCase();
  const migas: MigaERP[] | null =
    !esInicio && moduloNav
      ? [
          { label: "INICIO", href: RUTA_INICIO[moduloNav] },
          { label: modoSecocha && moduloNav === "finanzas" ? `ADM ${(getSedeActual()?.nombre ?? "SECOCHA").toUpperCase()}` : TITULO_INICIO[moduloNav], href: RUTA_INICIO[moduloNav] },
          { label: pantalla },
        ]
      : null;

  return (
    <ModuloLayout
      // Secocha: la Tesorería / Finanzas de la sede se llama ADM Secocha (Williams 2026-11-22)
      moduleName={modoSecocha ? (["TESORERIA", "FINANZAS"].includes(nombreModulo) ? `ADM ${(getSedeActual()?.nombre ?? "SECOCHA").toUpperCase()}` : `${nombreModulo} · ${(getSedeActual()?.nombre ?? "SECOCHA").toUpperCase()}`) : nombreModulo}
      sinMapa={esInicio}
      // Barra azul de accesos rápidos a la derecha: deja su espacio en PC
      mainClassName={moduloNav ? "lg:pr-24" : ""}
      sede={modoSecocha ? `Sucursal ${getSedeActual()?.nombre ?? "Secocha"}` : SEDE_PLANTA_PRINCIPAL}
      // El logo vuelve al INICIO del módulo actual
      inicio={pestanaAccion ? RUTA_INICIO[pestanaAccion.modulo] : (homePlantaDe(path) ?? inicioDe(sesion))}
      sesion={sesion}
      onSalir={salir}
      onSalirTodos={salirTodos}
      extra={
        <>
          {/* Sede de trabajo: fija para los usuarios de Secocha; SOPORTE cambia entre Arequipa y Secocha */}
          {isAdmin(sesion) && !esAdminSede(sesion) && !esUsuarioDeSede() && sedes.sedes.length > 1 ? (
            <button
              onClick={() => void elegirSedeErp(!modoSecocha ? "sucursal" : getSedeActual()?.codigo?.toUpperCase() === "SEC" ? "abancay" : "central")}
              className={
                "tip flex h-9 items-center gap-2 rounded-lg border px-2.5 text-[12px] font-semibold transition " +
                (modoSecocha ? "border-amber-400/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25" : "border-white/[0.08] glass-card text-[#d4d4d8] hover-cian hover:text-white")
              }
              data-tip={!modoSecocha ? "Trabajar el ERP en modo Secocha" : getSedeActual()?.codigo?.toUpperCase() === "SEC" ? "Pasar a la sede Abancay" : "Volver al ERP de Arequipa"}
              aria-label={modoSecocha ? "Cambiar a sede Arequipa" : "Cambiar a sede Secocha"}
            >
              <ArrowLeftRight size={14} />
              <span className="hidden sm:inline">{modoSecocha ? `Sede ${getSedeActual()?.nombre ?? "Secocha"}` : "Sede Arequipa"}</span>
            </button>
          ) : (
            modoSecocha && (
              <span className="flex h-9 items-center gap-1.5 rounded-lg border border-amber-400/60 bg-amber-500/15 px-2.5 text-[12px] font-semibold text-amber-200">
                <MapPin size={14} />
                <span className="hidden sm:inline">Sede {getSedeActual()?.nombre ?? "Secocha"}</span>
              </span>
            )
          )}
          <button
            onClick={() => setPaleta(true)}
            className="flex h-9 items-center gap-2.5 rounded-lg border border-white/[0.08] glass-card px-2.5 text-[13px] text-[#d4d4d8] transition hover-cian hover:text-white 2xl:w-72"
            aria-label="Abrir buscador global (Ctrl K)"
            title={buscador ? "Buscar REQ, OC, factura… (Ctrl K)" : "Buscar o ir a… (Ctrl K)"}
          >
            <Search size={15} className="shrink-0" />
            <span className="hidden flex-1 truncate text-left 2xl:block">{buscador ? "Buscar REQ, OC, factura…" : "Buscar o ir a…"}</span>
            <span className="hidden items-center gap-1 lg:flex">
              <Kbd>Ctrl</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
          {locales > 0 && (
            <button
              onClick={subirLocales}
              disabled={subiendo}
              className="tip flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-white/80 transition hover:bg-white/10 hover:text-white disabled:opacity-60"
              data-tip={`Subir datos de este navegador (${locales})`}
              aria-label="Subir datos de este navegador"
            >
              {subiendo ? <Loader2 size={16} className="animate-spin" /> : <CloudUpload size={16} />}
            </button>
          )}
        </>
      }
      overlays={
        <>
          {/* ERP v3.0: sin dock, sin barra lateral ni botón de acciones; la navegación son los botones del INICIO.
              Avisos: la campana del encabezado. Sin barra inferior Guardar / Cancelar (Williams 2026-11-21): cada
              formulario guarda con su propio botón. */}
          {/* Barra azul de accesos rápidos (Williams 2026-11-16): derecha, en todas las pantallas del módulo */}
          {moduloNav && sesion.modulos.length > 0 && (
            <BarraAccesos
              sesion={sesion}
              modulo={moduloNav}
              esInicio={esInicio}
              accionActiva={new URLSearchParams(busqueda).get("accion") ?? path.split("/")[2] ?? null}
              avisos={notifs.filter((n) => !(prefs.notifVistas ?? []).includes(n.clave)).length}
              onBuscar={() => setPaleta(true)}
              onSalir={salir}
              onSalirTodos={salirTodos}
            />
          )}
          <CommandPalette abierto={paleta} onCerrar={() => setPaleta(false)} comandos={comandos} documentos={documentos} />
          <DocViewerHost />
          <DatalistCatalogo />
          <Toaster />
          <VisorPDF />
        </>
      }
    >
      {sesion.modulos.length === 0 ? (
        <Aviso titulo="Sin módulos asignados">
          Su usuario ({sesion.usuario}, rol {sesion.rol}) inició sesión, pero todavía no tiene módulos habilitados. El administrador debe asignarlos en la tabla perfiles (columna modulos).
        </Aviso>
      ) : !permitido ? (
        <Aviso
          titulo="Acceso denegado"
          accion={
            <Link href={inicioDe(sesion)} className="mt-5 inline-flex rounded-lg bg-corp px-5 py-2 text-[13px] font-medium text-white shadow-rojo hover:bg-vino-900">
              Ir a mi módulo
            </Link>
          }
        >
          Su usuario ({sesion.usuario}) no tiene permiso para ver este módulo.
        </Aviso>
      ) : (
        <ModuloContenido
          key={path}
          encabezado={migas && moduloNav && <NavegacionERP migas={migas} inicio={RUTA_INICIO[moduloNav]} />}
          avisos={
            <>
              {sesion.soloLectura && (
                <div className="flex w-full items-center gap-2 rounded-xl border border-plomo-200 bg-surface px-4 py-2.5 text-sm text-fg-2 shadow-card">
                  <Eye size={16} className="shrink-0 text-plomo-500" /> Modo solo lectura: puede revisar todo y registrar observaciones, pero no guardar, editar ni eliminar.
                </div>
              )}
              {modulo && (
                <div className="w-full" data-sin-guardar>
                  <ObservacionesGerencia modulo={modulo} sesion={sesion} />
                </div>
              )}
            </>
          }
        >
          <>
            {soloLectura && (
              <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">
                Solo lectura: puede ver esta pantalla, pero no cambiarla. Lo define Soporte › Accesos.
              </div>
            )}
            <div {...(soloLectura ? ({ inert: "" } as Record<string, string>) : {})}>{children}</div>
          </>
        </ModuloContenido>
      )}
    </ModuloLayout>
  );
}

function Aviso({ titulo, children, accion }: { titulo: string; children: ReactNode; accion?: ReactNode }) {
  return (
    <div className="mx-auto mt-16 max-w-md animate-emerger rounded-2xl border border-plomo-200 bg-surface p-8 text-center shadow-card">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rojo-soft text-rojo">
        <ShieldAlert size={24} />
      </span>
      <h1 className="mt-4 text-xl font-semibold text-fg">{titulo}</h1>
      <p className="mt-1 text-sm text-plomo-500">{children}</p>
      {accion}
    </div>
  );
}
