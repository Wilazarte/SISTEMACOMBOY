"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Combine, Eye, EyeOff, FileSpreadsheet, Inbox, Package, PackagePlus, Pencil, Search, Tags, X } from "lucide-react";
import { Badge, Button, Card, CardHeader, Field, Input, Modal, Select, Table, Tabs, Td, Textarea, cn, ejecutarAsync, toast } from "@/components/ui";
import { precioCompraDe, ultimosPreciosCompra } from "@/lib/catalogoPrecios";
import { esAdminSede, isAdmin, perfilPlanta } from "@/lib/permisosPlanta";
import { BotonFiltros, BotonNuevo } from "@/components/ui/BotonFiltros";
import { SolicitarProducto } from "@/components/productos/ProductoInput";
import { CamposAltaSede, ListaAltasSede, altaConFicha, sedeDeFicha, useAltaSede } from "@/components/productos/AltaSede";
import { ImportarCatalogo } from "@/components/productos/ImportarCatalogo";
import { puedeCrearProductos } from "@/lib/productos-modelos";
import { revisarCatalogoFuncion } from "@/lib/productos-funcion";
import { FiltroCategoria, GestionCategorias, SelectCategoria, contarCategorias, pasaCategoria } from "@/components/productos/Categorias";
import { useTogglePanel } from "@/hooks/useTogglePanel";
import { getSesion } from "@/lib/auth";
import { UNIDADES } from "@/lib/empresa";
import { KEYS, fechaPE, r2, recargarDatos, useStore } from "@/lib/storage";
import {
  UMBRAL_SUGERENCIA,
  aprobarSolicitud,
  crearProducto,
  editarProducto,
  normalizarNombre,
  rechazarSolicitud,
  resolverSolicitudCon,
  similitud,
  sugerirCategoriaVigente,
  unificarProductos,
  useCatalogo,
  type DatosProducto,
  type ProductoMaestro,
  type SolicitudProducto,
} from "@/lib/productos";
import type { Compra, OrdenCompra, StockItem } from "@/lib/types";
import type { StockLocal } from "@/lib/sucursal-modelos";

export type Tab = "catalogo" | "categorias" | "solicitudes" | "duplicados" | "altas";

/**
 * Catálogo de Productos (módulo LOGÍSTICA desde 2026-12-01; antes pestaña de Ventas): contadores + sub-pestañas Catálogo | Solicitudes | Posibles duplicados.
 * Antes era la página /dashboard/productos (ahora redirige aquí). Crea, aprueba o unifica quien tiene permiso de edición.
 */
export function CatalogoProductos({ inicial = "catalogo" }: { inicial?: Tab }) {
  const { productos, solicitudes, disponible, listo } = useCatalogo();
  // Crea, aprueba y unifica quien tiene permiso de edición en Catálogo de productos (o creador / admin)
  const admin = puedeCrearProductos(getSesion());
  const [tab, setTab] = useState<Tab>(inicial);
  const pendientes = solicitudes.filter((s) => s.estado === "pendiente");
  const duplicados = useMemo(() => posiblesDuplicados(productos), [productos]);
  const sinCategoria = productos.filter((p) => !p.categoria?.trim()).length;
  // Campana "Producto nuevo solicitado": /dashboard/ventas?tab=productos&sub=solicitudes
  useEffect(() => {
    const sub = new URLSearchParams(window.location.search).get("sub");
    if (sub === "solicitudes" || sub === "duplicados" || sub === "categorias") setTab(sub);
  }, []);

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-bold leading-tight tracking-tight text-fg">Catálogo de Productos</h2>
          <p className="mt-1 text-[13px] text-plomo-500">Un producto físico = un solo nombre y SKU en Taller, sedes y sucursal. Crea o unifica quien tiene permiso de edición en Catálogo de productos.</p>
        </div>
        {!admin && !altaConFicha() && <span className="rounded-lg bg-plomo-100 px-3 py-1.5 text-xs font-semibold text-plomo-600">Consulta · para un producto nuevo use “Solicitar”</span>}
      </div>

      {listo && !disponible && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          Falta el catálogo en Supabase: ejecute supabase/migrations/20261022_unificar_productos.sql en el SQL Editor. Mientras tanto los formularios aceptan nombres libres.
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Contador label="Total en catálogo" valor={productos.length} icon={<Package size={18} />} onClick={() => setTab("catalogo")} />
        <Contador label="Sin categoría" valor={sinCategoria} icon={<Tags size={18} />} alerta={sinCategoria > 0} onClick={() => setTab("categorias")} />
        <Contador label="Solicitudes pendientes" valor={pendientes.length} icon={<Inbox size={18} />} alerta={pendientes.length > 0} onClick={() => setTab("solicitudes")} />
        <Contador label="Posibles duplicados" valor={duplicados.length} icon={<Combine size={18} />} alerta={duplicados.length > 0} onClick={() => setTab("duplicados")} />
      </div>

      <Tabs<Tab>
        enLinea
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "catalogo", label: "Catálogo", icon: <Package size={16} />, count: productos.length },
          { id: "categorias", label: "Categorías", icon: <Tags size={16} />, count: sinCategoria },
          { id: "solicitudes", label: "Solicitudes", icon: <Inbox size={16} />, count: pendientes.length },
          { id: "duplicados", label: "Posibles duplicados", icon: <Combine size={16} />, count: duplicados.length },
          { id: "altas", label: "Fichas de creación", icon: <PackagePlus size={16} /> },
        ]}
      />

      {tab === "catalogo" && <Catalogo productos={productos} admin={admin} />}
      {tab === "categorias" && <GestionCategorias productos={productos} admin={admin} />}
      {tab === "solicitudes" && <Solicitudes solicitudes={solicitudes} productos={productos} admin={admin} />}
      {tab === "duplicados" && <Duplicados pares={duplicados} admin={admin} />}
      {tab === "altas" && <ListaAltasSede />}
    </div>
  );
}

function Contador({ label, valor, icon, alerta, onClick }: { label: string; valor: number; icon: ReactNode; alerta?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-3 rounded-xl border border-plomo-200 bg-surface p-4 text-left shadow-sm transition hover:border-blue-600">
      <span className={cn("rounded-lg p-2", alerta ? "bg-amber-500/15 text-amber-400" : "bg-blue-600/15 text-blue-400")}>{icon}</span>
      <span>
        <span className="block text-xs font-semibold uppercase tracking-wide text-plomo-500">{label}</span>
        <span className="block text-2xl font-bold text-fg">{valor}</span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------
function Catalogo({ productos, admin }: { productos: ProductoMaestro[]; admin: boolean }) {
  const { showForm, setShowForm, showFiltros, setShowFiltros } = useTogglePanel();
  // Secocha (Williams 2026-12-08): cualquier usuario crea productos con la ficha obligatoria (no aprueba ni unifica)
  const crea = admin || altaConFicha();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [editar, setEditar] = useState<ProductoMaestro | null>(null);
  const [solicitar, setSolicitar] = useState(false);
  // Importar Excel al almacén de Secocha (Williams 2026-12-14): crea los productos con su ficha e ingresa el stock
  const importa = altaConFicha();
  const [importar, setImportar] = useState(false);
  const stock = useStore<StockItem[]>(KEYS.STOCK, []);
  const stockSuc = useStore<StockLocal[]>(KEYS.SUC_STOCK, []);
  const porProducto = useMemo(() => {
    const m = new Map<string, { alm: number; suc: number; sedes: Set<string> }>();
    const get = (k: string) => m.get(k) ?? (m.set(k, { alm: 0, suc: 0, sedes: new Set() }), m.get(k)!);
    stock.forEach((s) => {
      const x = get(normalizarNombre(s.nombre));
      x.alm = r2(x.alm + s.cantidad);
      x.sedes.add(s.sede);
    });
    stockSuc.forEach((s) => {
      const x = get(normalizarNombre(s.producto));
      x.suc = r2(x.suc + s.stock);
    });
    return m;
  }, [stock, stockSuc]);
  const conteoCat = useMemo(() => contarCategorias(productos.map((p) => p.categoria?.trim())), [productos]);
  const lista = productos.filter((p) => (!q || `${p.sku} ${p.nombre_normalizado} ${p.marca ?? ""}`.includes(normalizarNombre(q))) && pasaCategoria(p.categoria?.trim(), cat));
  const visibles = lista.slice(0, 200);
  // Precio de compra sin IGV (Williams 2026-12-02): solo Logística y SOPORTE, con botón para mostrarlo
  const compras = useStore<Compra[]>(KEYS.COMPRAS, []);
  const ordenes = useStore<OrdenCompra[]>(KEYS.ORDENES, []);
  const sesion = getSesion();
  const puedeVerPrecios = isAdmin(sesion) || esAdminSede(sesion) || perfilPlanta(sesion) === "logistica";
  const [verPrecios, setVerPrecios] = useState(false);
  const preciosCompra = useMemo(() => (verPrecios ? ultimosPreciosCompra(compras, ordenes) : new Map()), [verPrecios, compras, ordenes]);

  return (
    <div className="space-y-4">
      {showForm && crea && <FormProducto onListo={() => setShowForm(false)} />}
      <Card>
        <CardHeader
          title="Productos del catálogo"
          subtitle={`${productos.length} producto(s) · stock de todos los almacenes con el mismo producto`}
          action={
            <div className="flex flex-wrap gap-2">
              {puedeVerPrecios && (
                <Button size="sm" variant="secondary" onClick={() => setVerPrecios(!verPrecios)}>
                  {verPrecios ? <EyeOff size={14} /> : <Eye size={14} />} {verPrecios ? "Ocultar precios" : "Ver precios"}
                </Button>
              )}
              {!crea && (
                <Button size="sm" variant="secondary" onClick={() => setSolicitar(true)}>
                  <PackagePlus size={14} /> Solicitar nuevo producto
                </Button>
              )}
              {importa && (
                <Button size="sm" variant="secondary" onClick={() => setImportar(true)} title="Crear productos e ingresarlos al almacén de Secocha desde un Excel (incluye plantilla de ejemplo)">
                  <FileSpreadsheet size={14} /> Importar Excel
                </Button>
              )}
              {crea && <BotonNuevo abierto={showForm} onClick={() => setShowForm(!showForm)} label="Nuevo producto" />}
            </div>
          }
        />
        <div className="panel-filtros flex flex-wrap items-center gap-2 border-b border-plomo-100 px-4 py-2">
          <BotonFiltros abierto={showFiltros} onClick={() => setShowFiltros(!showFiltros)} activos={[q, cat].filter(Boolean).length} />
          {showFiltros && (
            <>
              <label className="relative min-w-[220px] flex-1">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-plomo-500" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar SKU, nombre, marca…" className="pl-9" aria-label="Buscar" />
              </label>
              <FiltroCategoria value={cat} onChange={setCat} conteo={conteoCat} />
            </>
          )}
        </div>
        <Table head={["SKU", "Producto", "Unidad", "Marca", "Categoría", "Stock almacenes", "Stock sucursal", ...(verPrecios ? ["Precio compra s/ IGV"] : []), ...(admin ? ["Acciones"] : [])]} empty={visibles.length === 0}>
          {visibles.map((p) => {
            const st = porProducto.get(p.nombre_normalizado);
            const pc = verPrecios ? precioCompraDe(preciosCompra, p) : undefined;
            return (
              <tr key={p.id} className={cn(!p.activo && "opacity-50")}>
                <Td className="font-semibold text-fg">{p.sku}</Td>
                <Td className="max-w-[360px]">
                  <span className="block truncate font-medium text-fg" title={p.nombre_normalizado}>
                    {p.nombre_normalizado}
                  </span>
                  {p.nombre_display !== p.nombre_normalizado && <span className="text-[11px] text-plomo-500">{p.nombre_display}</span>}
                </Td>
                <Td>{p.unidad}</Td>
                <Td>{p.marca || "-"}</Td>
                <Td>{p.categoria || <span className="text-xs text-amber-700">Sin categoría</span>}</Td>
                <Td className="text-right" >
                  <span title={st ? Array.from(st.sedes).join(", ") : ""}>{st?.alm ?? 0}</span>
                </Td>
                <Td className="text-right">{st?.suc ?? 0}</Td>
                {verPrecios && (
                  <Td className="text-right" >
                    {pc ? (
                      <span title={`${pc.documento} · ${pc.origen === "OC" ? "Orden de compra" : "Compra"} · ${pc.fecha}`}>
                        <span className="font-semibold text-fg">S/ {pc.precioSinIgv.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        <span className="block text-[11px] text-plomo-500">{pc.fecha}</span>
                      </span>
                    ) : (
                      <span className="text-xs text-plomo-500">Sin compras</span>
                    )}
                  </Td>
                )}
                {admin && (
                  <Td>
                    <Button size="sm" variant="ghost" onClick={() => setEditar(p)} title="Editar">
                      <Pencil size={14} />
                    </Button>
                  </Td>
                )}
              </tr>
            );
          })}
        </Table>
        {lista.length > visibles.length && <p className="px-4 py-3 text-xs text-plomo-500">Mostrando 200 de {lista.length}: use Buscar para encontrar el resto.</p>}
      </Card>
      {editar && <ModalEditar producto={editar} onClose={() => setEditar(null)} />}
      {importar && <ImportarCatalogo onClose={() => setImportar(false)} />}
      {solicitar && <SolicitarProducto nombre="" modulo="Catálogo" onClose={() => setSolicitar(false)} />}
    </div>
  );
}

/** Alta (administrador): POST /api/productos -> 409 si ya existe o se parece > 80 %. */
function FormProducto({ inicial, solicitudId, onListo }: { inicial?: Partial<DatosProducto>; solicitudId?: string; onListo: () => void }) {
  const [f, setF] = useState<DatosProducto>({ nombre: inicial?.nombre ?? "", unidad: inicial?.unidad ?? "UND", marca: inicial?.marca ?? "", categoria: inicial?.categoria ?? "", descripcion: "" });
  const [aviso, setAviso] = useState<{ mensaje: string; similar: boolean } | null>(null);
  const [guardando, setGuardando] = useState(false);
  // La categoría se sugiere por el nombre mientras no se elija a mano
  const [catManual, setCatManual] = useState(!!inicial?.categoria);
  // Secocha: ficha obligatoria (fecha, precios, motivo, factura de compra)
  const conFicha = altaConFicha() && !solicitudId;
  const ficha = useAltaSede();
  const guardar = async (forzar = false) => {
    if (conFicha && ficha.error) return setAviso({ mensaje: ficha.error, similar: false });
    setGuardando(true);
    try {
      const r = await crearProducto(f, { forzar, solicitudId, ...(conFicha ? { alta: ficha.alta, sedeId: sedeDeFicha() } : {}) });
      if (r.ok) {
        toast(`Producto creado: ${r.producto.sku} · ${r.producto.nombre_normalizado}`);
        onListo();
      } else setAviso({ mensaje: r.mensaje, similar: r.error === "PRODUCTO_SIMILAR" });
    } finally {
      setGuardando(false);
    }
  };
  const set = (k: keyof DatosProducto) => (e: { target: { value: string } }) => {
    setAviso(null);
    setF({ ...f, [k]: e.target.value, ...(k === "nombre" && !catManual ? { categoria: sugerirCategoriaVigente(e.target.value) ?? "" } : {}) });
  };
  return (
    <Card>
      <CardHeader title="Nuevo producto maestro" subtitle={`Se guardará como: ${normalizarNombre(f.nombre) || "—"}`} />
      <div className="grid gap-4 p-5 md:grid-cols-4">
        <Field label="Nombre oficial *" className="md:col-span-2">
          <Input value={f.nombre} onChange={set("nombre")} placeholder="Temple Blanco Pato 25KG" />
        </Field>
        <Field label="Unidad">
          <Select value={f.unidad} onChange={set("unidad")} options={UNIDADES.map((u) => ({ value: u, label: u }))} />
        </Field>
        <Field label="Marca">
          <Input value={f.marca} onChange={set("marca")} />
        </Field>
        <Field label="Categoría" hint={!catManual && f.categoria ? "Sugerida por el nombre" : undefined}>
          <SelectCategoria value={f.categoria ?? ""} onChange={(v) => (setCatManual(true), setF({ ...f, categoria: v }))} />
        </Field>
        <Field label="Descripción" className="md:col-span-3">
          <Input value={f.descripcion} onChange={set("descripcion")} />
        </Field>
        {conFicha && <CamposAltaSede alta={ficha.alta} setAlta={ficha.setAlta} className="md:col-span-4" />}
        {aviso && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200 md:col-span-4">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span className="flex-1">{aviso.mensaje}</span>
            {aviso.similar && (
              <Button size="sm" variant="secondary" onClick={() => void guardar(true)}>
                Es otro producto: crear igual
              </Button>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2 md:col-span-4">
          <Button variant="ghost" onClick={onListo}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={guardando || !f.nombre.trim() || (conFicha && !!ficha.error)} title={conFicha ? (ficha.error ?? undefined) : undefined}>
            <Check size={15} /> {guardando ? "Verificando…" : "Crear producto"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function ModalEditar({ producto, onClose }: { producto: ProductoMaestro; onClose: () => void }) {
  const [f, setF] = useState({ nombre_display: producto.nombre_display, unidad: producto.unidad, marca: producto.marca ?? "", categoria: producto.categoria ?? "", descripcion: producto.descripcion ?? "", activo: producto.activo });
  const guardar = async () => {
    if (await ejecutarAsync(() => editarProducto(producto.id, { ...f, marca: f.marca || null, categoria: f.categoria || null, descripcion: f.descripcion || null }), "Producto actualizado")) onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Editar ${producto.sku}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <p className="text-xs text-plomo-500 sm:col-span-2">
          Nombre en el sistema: <span className="font-semibold text-fg">{producto.nombre_normalizado}</span>. No se cambia aquí: para corregirlo cree el nombre correcto y unifique este en él.
        </p>
        <Field label="Nombre para mostrar" className="sm:col-span-2">
          <Input value={f.nombre_display} onChange={(e) => setF({ ...f, nombre_display: e.target.value })} />
        </Field>
        <Field label="Unidad">
          <Select value={f.unidad} onChange={(e) => setF({ ...f, unidad: e.target.value })} options={UNIDADES.map((u) => ({ value: u, label: u }))} />
        </Field>
        <Field label="Marca">
          <Input value={f.marca} onChange={(e) => setF({ ...f, marca: e.target.value })} />
        </Field>
        <Field label="Categoría">
          <SelectCategoria value={f.categoria} onChange={(v) => setF({ ...f, categoria: v })} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-fg-2">
          <input type="checkbox" checked={f.activo} onChange={(e) => setF({ ...f, activo: e.target.checked })} /> Activo (aparece en los formularios)
        </label>
        <Field label="Descripción" className="sm:col-span-2">
          <Textarea value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} />
        </Field>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()}>Guardar</Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
function Solicitudes({ solicitudes, productos, admin }: { solicitudes: SolicitudProducto[]; productos: ProductoMaestro[]; admin: boolean }) {
  const parecidos = (s: SolicitudProducto) =>
    productos
      .map((p) => ({ p, sim: similitud(s.nombre, p.nombre_normalizado) }))
      .filter((x) => x.sim >= UMBRAL_SUGERENCIA)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, 2);
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Solicitudes de producto nuevo" subtitle={admin ? "Apruebe (crea el producto), asígnelo a uno parecido o recháce la solicitud" : "Sus solicitudes y la respuesta del administrador"} />
        <Table head={["Fecha", "Producto pedido", "Unidad", "Pedido por", "Parecidos en catálogo", "Estado", ...(admin ? ["Acciones"] : [])]} empty={solicitudes.length === 0}>
          {solicitudes.map((s) => {
            const par = s.estado === "pendiente" ? parecidos(s) : [];
            return (
              <tr key={s.id}>
                <Td>{fechaPE(s.created_at.slice(0, 10))}</Td>
                <Td className="max-w-[280px]">
                  <span className="block truncate font-medium text-fg">{s.nombre}</span>
                  <span className="block truncate text-[11px] text-plomo-500">{[s.modulo, s.motivo].filter(Boolean).join(" · ")}</span>
                </Td>
                <Td>{s.unidad}</Td>
                <Td>{s.solicitado_usuario || "-"}</Td>
                <Td className="max-w-[260px]">
                  {par.length
                    ? par.map((x) => (
                        <span key={x.p.id} className="block truncate text-xs">
                          {x.p.nombre_normalizado} ({x.p.sku}) · {Math.round(x.sim * 100)} %
                          {admin && (
                            <button type="button" className="ml-1 text-blue-400 hover:underline" onClick={() => void ejecutarAsync(() => resolverSolicitudCon(s.id, x.p), `Asignada a ${x.p.sku}`)}>
                              usar este
                            </button>
                          )}
                        </span>
                      ))
                    : <span className="text-xs text-plomo-500">{s.respuesta ?? "-"}</span>}
                </Td>
                <Td>
                  <Badge estado={s.estado === "pendiente" ? "PENDIENTE" : s.estado === "aprobada" ? "APROBADA" : "ANULADA"} />
                </Td>
                {admin && (
                  <Td>
                    {s.estado === "pendiente" && (
                      <div className="flex gap-1">
                        <Button size="sm" onClick={() => void ejecutarAsync(() => aprobarSolicitud(s.id), `${s.nombre} aprobado: ya está en el catálogo`)}>
                          <Check size={14} /> Aprobar
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            const motivo = prompt("Motivo del rechazo (ej. ya existe como …):") ?? "";
                            if (motivo !== null) void ejecutarAsync(() => rechazarSolicitud(s.id, motivo), "Solicitud rechazada");
                          }}
                        >
                          <X size={14} />
                        </Button>
                      </div>
                    )}
                  </Td>
                )}
              </tr>
            );
          })}
        </Table>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------
type Par = { a: ProductoMaestro; b: ProductoMaestro; sim: number };

/** Pares de productos con nombres parecidos (misma palabra clave / medida): candidatos a unificar. */
function posiblesDuplicados(productos: ProductoMaestro[]): Par[] {
  const activos = productos.filter((p) => p.activo).slice(0, 3000);
  const out: Par[] = [];
  for (let i = 0; i < activos.length; i++)
    for (let j = i + 1; j < activos.length; j++) {
      const sim = similitud(activos[i].nombre_normalizado, activos[j].nombre_normalizado);
      if (sim >= 0.5) out.push({ a: activos[i], b: activos[j], sim });
    }
  return out.sort((x, y) => y.sim - x.sim).slice(0, 200);
}

function Duplicados({ pares, admin }: { pares: Par[]; admin: boolean }) {
  const { productos } = useCatalogo();
  // Misma función y medidas con distinto nombre (Williams 2026-12-28): se revisa todo el catálogo
  const funcionales = useMemo(() => revisarCatalogoFuncion(productos), [productos]);
  const [manual, setManual] = useState<{ origen: string; destino: string }>({ origen: "", destino: "" });
  const unificar = async (origen: ProductoMaestro, destino: ProductoMaestro) => {
    if (!confirm(`¿Unificar ${origen.sku} "${origen.nombre_normalizado}" en ${destino.sku} "${destino.nombre_normalizado}"?\n\nEl stock de ${origen.sku} se suma a ${destino.sku} en cada almacén y el nombre antiguo queda como alias. No se puede deshacer.`)) return;
    const ok = await ejecutarAsync(async () => {
      const r = await unificarProductos(origen.id, destino.id);
      toast(`${r.origen} unificado en ${r.destino} · ${r.filas_stock} fila(s) de stock movidas`);
      await recargarDatos(KEYS.STOCK, KEYS.SUC_STOCK);
    }, "Productos unificados");
    if (ok) setManual({ origen: "", destino: "" });
  };
  const opciones = productos.map((p) => ({ value: p.id, label: `${p.sku} · ${p.nombre_normalizado}` }));
  const o = productos.find((p) => p.id === manual.origen);
  const d = productos.find((p) => p.id === manual.destino);
  return (
    <div className="space-y-4">
      {admin && (
        <Card>
          <CardHeader title="Unificar dos productos" subtitle="Ej: PATO TEMPLE → TEMPLE BLANCO PATO 25KG. El primero desaparece y su stock y su nombre pasan al segundo." />
          <div className="grid gap-3 p-5 md:grid-cols-[1fr_1fr_auto]">
            <Field label="Producto duplicado (se elimina)">
              <Select value={manual.origen} onChange={(e) => setManual({ ...manual, origen: e.target.value })} placeholder="Elija…" options={opciones} />
            </Field>
            <Field label="Producto oficial (se queda)">
              <Select value={manual.destino} onChange={(e) => setManual({ ...manual, destino: e.target.value })} placeholder="Elija…" options={opciones} />
            </Field>
            <div className="flex items-end">
              <Button disabled={!o || !d || o.id === d.id} onClick={() => o && d && void unificar(o, d)}>
                <Combine size={15} /> Unificar
              </Button>
            </div>
          </div>
        </Card>
      )}
      <Card>
        <CardHeader title="Misma función, distinto nombre" subtitle="Productos con la misma función y las mismas medidas que están con nombres distintos. Revise y unifique: no deben existir dos." />
        <Table head={["Función y medidas", "Productos del grupo", "Unidad"]} empty={funcionales.length === 0}>
          {funcionales.map((g) => (
            <tr key={g.productos.map((p) => p.id).join("|")}>
              <Td className="max-w-[260px]">
                <span className="block truncate">{g.firma}</span>
                <span className="text-[11px] text-plomo-500">{`${g.productos.length} productos`}</span>
              </Td>
              <Td className="max-w-[420px]">
                {g.productos.map((p) => (
                  <span key={p.id} className="block truncate">{`${p.sku} · ${p.nombre_normalizado}${p.marca ? ` · ${p.marca}` : ""}`}</span>
                ))}
              </Td>
              <Td>{[...new Set(g.productos.map((p) => p.unidad))].join(" / ")}</Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card>
        <CardHeader title="Posibles duplicados" subtitle="Nombres parecidos en el catálogo. Revise y unifique los que son el mismo producto físico." />
        <Table head={["Producto A", "Producto B", "Parecido", ...(admin ? ["Unificar"] : [])]} empty={pares.length === 0}>
          {pares.map(({ a, b, sim }) => (
            <tr key={`${a.id}|${b.id}`}>
              <Td className="max-w-[320px]">
                <span className="block truncate">{a.nombre_normalizado}</span>
                <span className="text-[11px] text-plomo-500">{`${a.sku} · ${a.unidad}`}</span>
              </Td>
              <Td className="max-w-[320px]">
                <span className="block truncate">{b.nombre_normalizado}</span>
                <span className="text-[11px] text-plomo-500">{`${b.sku} · ${b.unidad}`}</span>
              </Td>
              <Td className="text-right">{Math.round(sim * 100)} %</Td>
              {admin && (
                <Td>
                  <div className="flex gap-1">
                    <Button size="sm" variant="secondary" onClick={() => void unificar(b, a)} title={`Queda ${a.sku}`}>
                      ← Queda A
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => void unificar(a, b)} title={`Queda ${b.sku}`}>
                      Queda B →
                    </Button>
                  </div>
                </Td>
              )}
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
