"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Ban, ListPlus, Paperclip, Pencil, Plus, Search } from "lucide-react";
import { ErpStatsCard, ErpTable, ErpTd } from "@/components/erp";
import { Button, Field, Input, Modal, Select, Textarea, ejecutarAsync, toast } from "@/components/ui";
import { abrirArchivo, fechaPE, getOrdenes, getStock, subirBaucher } from "@/lib/storage";
import { getSesion } from "@/lib/auth";
import { actualizarRegistro, crearRegistro, useRegistros, type Registro } from "@/lib/registros";
import { defRegistro, type CampoDef, type DefRegistro } from "@/lib/registrosDef";

// Pantalla genérica de las fichas que se guardan como registro (lib/registrosDef.ts, tabla registros_modulo).
// Formulario, tabla con búsqueda, avisos (vencimientos), totales, cambio de estado y anulación. Nunca borra.

/** Cálculos que necesitan datos del sistema (stock, pagos de OC). */
function completarConSistema(def: DefRegistro, d: Record<string, unknown>): Record<string, unknown> {
  if (def.slug === "inventario-fisico" && typeof d.producto === "string") {
    const n = d.producto.trim().toUpperCase();
    const alm = String(d.almacen ?? "").toUpperCase();
    const saldo = getStock()
      .filter((s) => s.nombre === n && (!alm || s.sede.toUpperCase().includes(alm.includes("SECOCHA") ? "SECOCHA" : "TALLER")))
      .reduce((a, s) => a + s.cantidad, 0);
    return { ...d, producto: n, sistema: saldo };
  }
  if (def.slug === "conciliacion-bancaria") {
    const op = String(d.operacion ?? "").trim().toUpperCase();
    const monto = Math.abs(Number(d.monto) || 0);
    const fecha = String(d.fecha ?? "");
    const oc = getOrdenes().find(
      (o) =>
        o.bancarizacion &&
        ((op && (o.bancarizacion.nroOperacion ?? "").toUpperCase() === op) ||
          (Math.abs((Number(o.total) || 0) - monto) < 0.01 && Math.abs(Date.parse(o.bancarizacion.fecha) - Date.parse(fecha)) <= 3 * 86_400_000))
    );
    return oc ? { ...d, documento: `${oc.numero} · ${oc.proveedor}` } : d;
  }
  return d;
}

const valorTexto = (c: CampoDef, v: unknown): string => {
  if (v === undefined || v === null || v === "") return "-";
  if (c.tipo === "fecha") return fechaPE(String(v));
  if (c.tipo === "moneda") return `S/ ${(Number(v) || 0).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (c.tipo === "archivo") return "Adjunto";
  return String(v);
};

export function RegistroModulo({ slug }: { slug: string }) {
  const def = defRegistro(slug);
  if (!def) return <p className="p-6 text-white">Ficha no encontrada.</p>;
  return <Pantalla def={def} />;
}

function Pantalla({ def }: { def: DefRegistro }) {
  const { registros, cargando, error } = useRegistros(def.modulo, def.slug);
  const [q, setQ] = useState("");
  const [verAnulados, setVerAnulados] = useState(false);
  const [editando, setEditando] = useState<Registro | "nuevo" | null>(null);
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [estadoForm, setEstadoForm] = useState("");
  const [subiendo, setSubiendo] = useState(false);
  const [plantilla, setPlantilla] = useState<string | null>(null);
  const estados = def.estados ?? ["ACTIVO"];
  const rol = (getSesion()?.rol as string | undefined) ?? "";
  const puedeEstado = !def.rolesEstado || def.rolesEstado.includes(rol);
  const enTabla = def.campos.filter((c) => c.enTabla);

  const lista = useMemo(() => {
    const t = q.trim().toUpperCase();
    return registros
      .filter((r) => verAnulados || r.estado !== "ANULADO")
      .filter((r) => !t || JSON.stringify(r.data).toUpperCase().includes(t) || r.estado.includes(t));
  }, [registros, q, verAnulados]);
  const conAviso = registros.filter((r) => r.estado !== "ANULADO" && !(def.cerrados ?? []).includes(r.estado) && def.aviso?.(r.data, r));

  const abrir = (r: Registro | "nuevo") => {
    setEditando(r);
    setForm(r === "nuevo" ? {} : { ...r.data });
    setEstadoForm(r === "nuevo" ? estados[0] : r.estado);
  };

  const adjuntar = async (clave: string, archivo?: File) => {
    if (!archivo) return;
    setSubiendo(true);
    try {
      const { ref } = await subirBaucher(archivo, `registro-${def.slug}`);
      setForm((f) => ({ ...f, [clave]: ref, [`${clave}Nombre`]: archivo.name }));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSubiendo(false);
    }
  };

  const guardar = async () => {
    const faltan = def.campos.filter((c) => c.requerido && (form[c.clave] === undefined || form[c.clave] === "")).map((c) => c.etiqueta);
    if (faltan.length) return toast(`Complete: ${faltan.join(", ")}`, "error");
    let data = def.calcular ? def.calcular(form) : form;
    data = completarConSistema(def, data);
    if (def.calcular) data = def.calcular(data);
    // Conciliación: si encontró el pago y sigue por conciliar, pasa a conciliado
    let estado = estadoForm;
    if (def.slug === "conciliacion-bancaria" && data.documento && estado === "POR CONCILIAR") estado = "CONCILIADO";
    if (def.slug === "inventario-fisico" && Number(data.diferencia) === 0 && estado === "CONTADO") estado = "SIN DIFERENCIA";
    const ok = await ejecutarAsync(
      () => (editando === "nuevo" ? crearRegistro(def.modulo, def.slug, data, estado) : actualizarRegistro((editando as Registro).id, { data, ...(puedeEstado ? { estado } : {}) })),
      editando === "nuevo" ? "Registro guardado" : "Registro actualizado"
    );
    if (ok) setEditando(null);
  };

  const anular = async (r: Registro) => {
    await ejecutarAsync(() => actualizarRegistro(r.id, { estado: "ANULADO" }), "Registro anulado (no se borra)");
  };

  const crearPlantilla = async () => {
    if (!def.plantilla || !plantilla) return;
    const filas = def.plantilla.crear(plantilla);
    const ok = await ejecutarAsync(async () => {
      for (const f of filas) await crearRegistro(def.modulo, def.slug, f, estados[0]);
    }, `${filas.length} registro(s) creados`);
    if (ok) setPlantilla(null);
  };

  const campo = (c: CampoDef) => {
    const v = form[c.clave];
    const set = (x: unknown) => setForm((f) => ({ ...f, [c.clave]: x }));
    if (c.tipo === "textarea") return <Textarea value={String(v ?? "")} onChange={(e) => set(e.target.value)} />;
    if (c.tipo === "select") return <Select value={String(v ?? "")} onChange={(e) => set(e.target.value)} placeholder="Elija…" options={(c.opciones ?? []).map((o) => ({ value: o, label: o }))} />;
    if (c.tipo === "archivo")
      return (
        <div>
          <Input type="file" accept="image/*,application/pdf" disabled={subiendo} onChange={(e) => void adjuntar(c.clave, e.target.files?.[0])} />
          {typeof v === "string" && v && <span className="mt-1 block text-xs text-plomo-500">Adjunto: {String(form[`${c.clave}Nombre`] ?? "archivo")}</span>}
        </div>
      );
    const tipo = c.tipo === "fecha" ? "date" : c.tipo === "mes" ? "month" : c.tipo === "numero" || c.tipo === "moneda" ? "number" : "text";
    return (
      <Input
        type={tipo}
        step={c.tipo === "moneda" ? "0.01" : c.tipo === "numero" ? "any" : undefined}
        value={v === undefined || v === null ? "" : String(v)}
        onChange={(e) => set(tipo === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)}
      />
    );
  };

  const totales = def.totales?.(registros) ?? [
    ["Registros", String(registros.filter((r) => r.estado !== "ANULADO").length)],
    ["Con aviso", String(conAviso.length)],
    ["Anulados", String(registros.filter((r) => r.estado === "ANULADO").length)],
  ];

  return (
    <div className="w-full space-y-4 text-white">
      <header className="rounded-xl border border-white/[0.08] glass-card px-5 py-4">
        <h1 className="text-2xl font-bold uppercase">{def.titulo}</h1>
        <p className="text-[13px] text-[#9CA3AF]">{def.descripcion}</p>
      </header>

      {error && <p className="rounded-lg border border-[#fbbf24]/40 bg-[#fbbf24]/10 px-4 py-3 text-[13px] text-[#fbbf24]">{error}</p>}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {totales.map(([t, v], i) => (
          <ErpStatsCard key={t} icono={i === 0 ? <ListPlus size={18} /> : <AlertTriangle size={18} />} titulo={t} valor={v} />
        ))}
      </div>

      {conAviso.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-[#fbbf24]/40 bg-[#fbbf24]/10 px-4 py-3 text-[13px] text-[#fbbf24]">
          {conAviso.slice(0, 8).map((r) => (
            <li key={r.id} className="flex items-center gap-2">
              <AlertTriangle size={14} /> {String(r.data[enTabla[0]?.clave ?? ""] ?? "")}
              {enTabla[1] ? ` · ${valorTexto(enTabla[1], r.data[enTabla[1].clave])}` : ""}: {def.aviso?.(r.data, r)}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-72">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-plomo-500" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar…" className="pl-9" />
        </div>
        <label className="flex items-center gap-1.5 text-[13px]">
          <input type="checkbox" checked={verAnulados} onChange={(e) => setVerAnulados(e.target.checked)} /> Ver anulados
        </label>
        <div className="ml-auto flex gap-2">
          {def.plantilla && (
            <Button variant="secondary" onClick={() => setPlantilla("")}>
              <ListPlus size={14} /> {def.plantilla.boton}
            </Button>
          )}
          <Button onClick={() => abrir("nuevo")}>
            <Plus size={14} /> Nuevo
          </Button>
        </div>
      </div>

      <ErpTable
        tarjetas
        head={[...enTabla.map((c) => c.etiqueta), "Estado", "Aviso", "Registró", "Acción"]}
        empty={!cargando && lista.length === 0}
        vacio={cargando ? "Cargando…" : "Aún no hay registros."}
      >
        {lista.map((r) => {
          const aviso = r.estado !== "ANULADO" && !(def.cerrados ?? []).includes(r.estado) ? def.aviso?.(r.data, r) : null;
          return (
            <tr key={r.id} className={r.estado === "ANULADO" ? "opacity-50" : ""}>
              {enTabla.map((c) => (
                <ErpTd key={c.clave}>
                  {c.tipo === "archivo" && typeof r.data[c.clave] === "string" ? (
                    <button type="button" onClick={() => abrirArchivo(String(r.data[c.clave]))} className="inline-flex items-center gap-1 text-[#60a5fa] underline">
                      <Paperclip size={12} /> ver
                    </button>
                  ) : (
                    valorTexto(c, r.data[c.clave])
                  )}
                </ErpTd>
              ))}
              <ErpTd className="font-semibold">{r.estado}</ErpTd>
              <ErpTd className={aviso ? "text-[#fbbf24]" : ""}>{aviso ?? "-"}</ErpTd>
              <ErpTd className="text-[12px]">
                {r.creado_por_nombre ?? "-"}
                {r.actualizado_por_nombre ? <span className="block text-[#9CA3AF]">editó {r.actualizado_por_nombre}</span> : null}
              </ErpTd>
              <ErpTd>
                {r.estado !== "ANULADO" && (
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => abrir(r)}>
                      <Pencil size={13} /> Editar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void anular(r)} title="Anular (no se borra)">
                      <Ban size={13} />
                    </Button>
                  </div>
                )}
              </ErpTd>
            </tr>
          );
        })}
      </ErpTable>

      <Modal open={!!editando} onClose={() => setEditando(null)} title={editando === "nuevo" ? `Nuevo · ${def.titulo}` : `Editar · ${def.titulo}`} wide>
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {def.campos.map((c) => (
              <Field key={c.clave} label={`${c.etiqueta}${c.requerido ? " *" : ""}`} hint={c.ayuda} className={c.tipo === "textarea" ? "sm:col-span-2" : ""}>
                {campo(c)}
              </Field>
            ))}
            {estados.length > 1 && (
              <Field label="Estado" hint={puedeEstado ? undefined : "Solo el aprobador cambia el estado"}>
                <Select value={estadoForm} disabled={!puedeEstado} onChange={(e) => setEstadoForm(e.target.value)} options={estados.map((e) => ({ value: e, label: e }))} />
              </Field>
            )}
          </div>
          {editando && editando !== "nuevo" && (
            <div className="text-[12px] text-plomo-500">
              <p className="font-semibold">Trazabilidad</p>
              {editando.historial.map((h, i) => (
                <p key={i}>
                  {new Date(h.fecha).toLocaleString("es-PE")} · {h.accion} · {h.persona}
                </p>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditando(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void guardar()} disabled={subiendo}>
              Guardar
            </Button>
          </div>
        </div>
      </Modal>

      {def.plantilla && (
        <Modal open={plantilla !== null} onClose={() => setPlantilla(null)} title={def.plantilla.boton}>
          <div className="space-y-3">
            <Field label={def.plantilla.pedir.etiqueta}>
              <Input type={def.plantilla.pedir.tipo === "mes" ? "month" : "text"} value={plantilla ?? ""} onChange={(e) => setPlantilla(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPlantilla(null)}>
                Cancelar
              </Button>
              <Button onClick={() => void crearPlantilla()} disabled={!plantilla}>
                Crear
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default RegistroModulo;
