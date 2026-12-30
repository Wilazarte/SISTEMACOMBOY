"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, Printer, ShieldAlert, UserPlus } from "lucide-react";
import { Button, Card, CardHeader, Empty, Field, Input, cn } from "@/components/ui";
import { VerificarDni } from "@/components/VerificarDni";
import type { DniReniec } from "@/lib/dni";
import { getSesion } from "@/lib/auth";
import { SOLO_ALMACEN } from "@/lib/inicioModulos";
import { esSoporteReal } from "@/lib/permisosPlanta";
import { useTrabajadores } from "@/lib/storage";
import {
  ESTADOS_ACCESO,
  actualizarAcceso,
  MODULOS_ACCESO,
  MODULOS_EXTRA_ACCESO,
  NIVELES_PERMISO,
  nivelSubmodulo,
  submodulosDeAcceso,
  type NivelPermiso,
  nombreModuloAcceso,
  accionAcceso,
  crearAcceso,
  enlaceAcceso,
  listarAccesos,
  validarAcceso,
  type AccesoSistema,
  type DatosAcceso,
} from "@/lib/accesos";
import { imprimirFormularioAcceso } from "@/lib/accesosPdf";

const VACIO: DatosAcceso = { dni: "", nombre_completo: "", celular: "", correo: "", puesto: "", fecha_inicio: "", fecha_cese: "", modulo: "", modulos_extra: [], permisos_submodulos: {} };

const fechaCorta = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

/** Panel Soporte › Accesos al sistema: una cuenta por persona, con DNI verificado y formulario firmado. */
export function PanelAccesos() {
  const sesion = getSesion();
  const trabajadores = useTrabajadores();
  const [lista, setLista] = useState<AccesoSistema[]>([]);
  const [cargando, setCargando] = useState(true);
  const [form, setForm] = useState<DatosAcceso>(VACIO);
  const [trabajadorId, setTrabajadorId] = useState("");
  const [errores, setErrores] = useState<string[]>([]);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [enlaces, setEnlaces] = useState<Record<string, string>>({});
  const [editandoId, setEditandoId] = useState<string | null>(null);

  const recargar = async () => {
    try {
      setLista(await listarAccesos());
    } catch (e) {
      setMensaje({ tipo: "error", texto: (e as Error).message });
    } finally {
      setCargando(false);
    }
  };
  useEffect(() => {
    void recargar();
    // "Dar acceso" en la tarjeta del módulo (INICIO Soporte): el formulario abre con ese módulo elegido
    const pedido = new URLSearchParams(window.location.search).get("modulo");
    if (pedido && MODULOS_ACCESO.some((m) => m.value === pedido)) setForm((f) => ({ ...f, modulo: pedido }));
  }, []);

  /** Lo que es solo de Almacén se configura en Almacén; en Logística sale únicamente si ya tenía un nivel guardado. */
  const submodulosVisibles = (m: string, permisos: DatosAcceso["permisos_submodulos"]) =>
    submodulosDeAcceso(m).filter((a) => m !== "logistica" || !SOLO_ALMACEN.has(a.slug) || !!permisos?.[m]?.[a.slug]);

  /** Atajo (Williams 2026-12-30): todo el módulo en vista (solo lectura) o en edición. Se guarda con "Guardar cambios". */
  const ponerTodo = (modulos: string[], nivel: "lectura" | "edicion") =>
    setForm((f) => {
      const todos = { ...(f.permisos_submodulos ?? {}) };
      for (const m of modulos) {
        // Edición es el valor por defecto: no se guarda nada
        todos[m] = nivel === "edicion" ? {} : Object.fromEntries(submodulosVisibles(m, f.permisos_submodulos).map((a) => [a.slug, nivel]));
      }
      return { ...f, permisos_submodulos: todos };
    });

  const trabajadoresActivos = useMemo(() => trabajadores.filter((t) => t.activo), [trabajadores]);
  const set = (k: keyof DatosAcceso) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  /** Elegir un trabajador de Planilla autocompleta sus datos. */
  const elegirTrabajador = (id: string) => {
    setTrabajadorId(id);
    const t = trabajadores.find((x) => x.id === id);
    if (!t) return;
    setForm((f) => ({
      ...f,
      trabajador_id: id,
      dni: t.dni?.replace(/\D/g, "").slice(0, 8) || f.dni,
      nombre_completo: t.nombre?.toUpperCase() || f.nombre_completo,
      puesto: t.cargo || f.puesto,
      fecha_inicio: t.fechaIngreso || f.fecha_inicio,
      celular: t.celular?.replace(/\D/g, "").slice(-9) || f.celular,
    }));
  };

  const alVerificarDni = (r: DniReniec) => setForm((f) => ({ ...f, nombre_completo: r.nombreCompleto || f.nombre_completo }));

  const editar = (a: AccesoSistema) => {
    setEditandoId(a.id);
    setTrabajadorId(a.trabajador_id ?? "");
    setErrores([]);
    setForm({ dni: a.dni, nombre_completo: a.nombre_completo, celular: a.celular, correo: a.correo, puesto: a.puesto, fecha_inicio: a.fecha_inicio, fecha_cese: a.fecha_cese ?? "", modulo: a.modulo, modulos_extra: a.modulos_extra ?? [], permisos_submodulos: a.permisos_submodulos ?? {} });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const cancelarEdicion = () => {
    setEditandoId(null);
    setTrabajadorId("");
    setForm(VACIO);
    setErrores([]);
  };

  const guardar = async () => {
    const e = validarAcceso(form);
    setErrores(e);
    if (e.length) return;
    setOcupado(true);
    try {
      if (editandoId) {
        const cambiado = await actualizarAcceso(editandoId, { ...form, trabajador_id: trabajadorId || undefined, fecha_cese: form.fecha_cese });
        setMensaje({ tipo: "ok", texto: `Datos de ${cambiado.nombre_completo} actualizados. Quedó registrado en la bitácora.` });
        cancelarEdicion();
        await recargar();
        return;
      }
      const nuevo = await crearAcceso({ ...form, trabajador_id: trabajadorId || undefined, fecha_cese: form.fecha_cese });
      setMensaje({ tipo: "ok", texto: `Acceso creado para ${nuevo.nombre_completo}. Imprima el formulario, que lo firme y huelle, y luego confirme la firma aquí.` });
      setForm(VACIO);
      setTrabajadorId("");
      await recargar();
      imprimirFormularioAcceso(nuevo);
    } catch (err) {
      setMensaje({ tipo: "error", texto: (err as Error).message });
    } finally {
      setOcupado(false);
    }
  };

  const accion = async (a: AccesoSistema, tipo: "firma" | "suspender" | "reactivar" | "cesar") => {
    const pregunta = {
      firma: `¿Confirma que ${a.nombre_completo} firmó y huelló el formulario? La cuenta quedará activa.`,
      suspender: `¿Suspender el acceso de ${a.nombre_completo}? No podrá ingresar hasta reactivarlo.`,
      reactivar: `¿Reactivar el acceso de ${a.nombre_completo}?`,
      cesar: `¿Registrar el cese de ${a.nombre_completo}? La cuenta se desactiva y se conserva en el historial.`,
    }[tipo];
    if (!window.confirm(pregunta)) return;
    setOcupado(true);
    try {
      await accionAcceso(a.id, tipo);
      setMensaje({ tipo: "ok", texto: "Listo. Quedó registrado en la bitácora." });
      await recargar();
    } catch (err) {
      setMensaje({ tipo: "error", texto: (err as Error).message });
    } finally {
      setOcupado(false);
    }
  };

  const generarEnlace = async (a: AccesoSistema) => {
    setOcupado(true);
    try {
      const url = await enlaceAcceso(a.id);
      setEnlaces((m) => ({ ...m, [a.id]: url }));
      setMensaje({ tipo: "ok", texto: "Enlace generado. Entréguelo a la persona en persona o por WhatsApp; sirve para crear su contraseña." });
    } catch (err) {
      setMensaje({ tipo: "error", texto: (err as Error).message });
    } finally {
      setOcupado(false);
    }
  };

  if (!esSoporteReal(sesion)) return <Empty icon={<ShieldAlert size={28} />} text="Solo SOPORTE puede administrar los accesos al sistema." />;

  const campo = "w-full";
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title={editandoId ? "Editar acceso" : "Nuevo acceso al sistema"} subtitle="Una cuenta por persona. El DNI se verifica con RENIEC." />
        <div className="grid gap-3 p-4 md:grid-cols-2">
          <Field label="Trabajador de Planilla (opcional: autocompleta)" className="md:col-span-2">
            <select className={cn(campo, "rounded-lg border px-3 py-2 text-sm")} value={trabajadorId} onChange={(e) => elegirTrabajador(e.target.value)}>
              <option value="">— Nuevo, no está en Planilla —</option>
              {trabajadoresActivos.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre} · DNI {t.dni}
                </option>
              ))}
            </select>
          </Field>
          <Field label="DNI">
            <div className="flex items-center gap-2">
              <Input className={campo} inputMode="numeric" maxLength={8} value={form.dni} onChange={(e) => setForm((f) => ({ ...f, dni: e.target.value.replace(/\D/g, "").slice(0, 8) }))} />
              <VerificarDni dni={form.dni} onVerificado={alVerificarDni} />
            </div>
          </Field>
          <Field label="Nombre completo">
            <Input className={campo} value={form.nombre_completo} onChange={set("nombre_completo")} />
          </Field>
          <Field label="WhatsApp (9 dígitos)">
            <Input className={campo} inputMode="tel" maxLength={9} value={form.celular} onChange={(e) => setForm((f) => ({ ...f, celular: e.target.value.replace(/\D/g, "").slice(0, 9) }))} />
          </Field>
          <Field label="Correo (es su usuario para entrar)">
            <Input className={campo} type="email" value={form.correo} onChange={set("correo")} />
          </Field>
          <Field label="Puesto">
            <Input className={campo} value={form.puesto} onChange={set("puesto")} />
          </Field>
          <Field label="Fecha de inicio">
            <Input className={campo} type="date" value={form.fecha_inicio} onChange={set("fecha_inicio")} />
          </Field>
          <Field label="Fecha de cese (vacío = indefinida)">
            <Input className={campo} type="date" value={form.fecha_cese} onChange={set("fecha_cese")} />
          </Field>
          <Field label="Módulo principal (su INICIO al entrar)" className="md:col-span-2">
            <select
              className={cn(campo, "rounded-lg border px-3 py-2 text-sm")}
              value={form.modulo}
              onChange={(e) => setForm((f) => ({ ...f, modulo: e.target.value, modulos_extra: (f.modulos_extra ?? []).filter((x) => x !== e.target.value) }))}
            >
              <option value="">— Elija el área —</option>
              {MODULOS_ACCESO.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>
          {form.modulo && !["secocha", "abancay", "gerencia"].includes(form.modulo) && (
            <Field label="Módulos adicionales (opcional: también podrá entrar a estos)" className="md:col-span-2">
              <div className="flex flex-wrap gap-2">
                {MODULOS_EXTRA_ACCESO.filter((m) => m.value !== form.modulo).map((m) => {
                  const marcado = (form.modulos_extra ?? []).includes(m.value);
                  return (
                    <label key={m.value} className={cn("inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm", marcado && "btn-sec")}>
                      <input
                        type="checkbox"
                        checked={marcado}
                        onChange={() =>
                          setForm((f) => {
                            const actual = f.modulos_extra ?? [];
                            return { ...f, modulos_extra: marcado ? actual.filter((x) => x !== m.value) : [...actual, m.value] };
                          })
                        }
                      />
                      {m.label}
                    </label>
                  );
                })}
              </div>
            </Field>
          )}
        </div>
        {(form.modulo ? [form.modulo, ...(form.modulos_extra ?? [])] : []).some((m) => submodulosDeAcceso(m).length > 0) && (
          <div className="space-y-3 px-4 md:col-span-2">
            <div>
              <p className="text-sm font-semibold text-slate-800">Permisos por submódulo</p>
              <p className="text-xs text-slate-500">Edición: puede cambiar. Vista (solo lectura): ve la pantalla sin cambiar nada. Sin acceso: el botón no aparece en su INICIO. Por defecto, edición.</p>
            </div>
            {(form.modulos_extra ?? []).length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                <span>Todos sus módulos:</span>
                <Button size="sm" variant="secondary" onClick={() => ponerTodo([form.modulo, ...(form.modulos_extra ?? [])], "lectura")}>Todo en vista</Button>
                <Button size="sm" variant="secondary" onClick={() => ponerTodo([form.modulo, ...(form.modulos_extra ?? [])], "edicion")}>Todo en edición</Button>
              </div>
            )}
            {[form.modulo, ...(form.modulos_extra ?? [])].map((m) => {
              const subs = submodulosVisibles(m, form.permisos_submodulos);
              if (!subs.length) return null;
              const cuantos = (n: NivelPermiso) => subs.filter((a) => nivelSubmodulo(form.permisos_submodulos, m, a.slug) === n).length;
              return (
                <details key={m} open className="rounded-lg border border-slate-200 p-3">
                  <summary className="cursor-pointer text-sm font-medium text-slate-800">{nombreModuloAcceso(m)}</summary>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={() => ponerTodo([m], "lectura")}>Todo en vista</Button>
                    <Button size="sm" variant="secondary" onClick={() => ponerTodo([m], "edicion")}>Todo en edición</Button>
                    <span className="text-xs text-slate-500">
                      {cuantos("edicion")} en edición · {cuantos("lectura")} en vista · {cuantos("ninguno")} sin acceso
                    </span>
                  </div>
                  <div className="mt-3 grid gap-2 md:grid-cols-2">
                    {subs.map((a) => (
                      <div key={a.slug} className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate text-slate-700" title={a.label}>{a.label}</span>
                        <select
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm"
                          value={nivelSubmodulo(form.permisos_submodulos, m, a.slug)}
                          onChange={(e) =>
                            setForm((f) => {
                              const todos = { ...(f.permisos_submodulos ?? {}) };
                              const del = { ...(todos[m] ?? {}) };
                              const nivel = e.target.value as NivelPermiso;
                              if (nivel === "edicion") delete del[a.slug];
                              else del[a.slug] = nivel;
                              todos[m] = del;
                              return { ...f, permisos_submodulos: todos };
                            })
                          }
                        >
                          {NIVELES_PERMISO.map((n) => (
                            <option key={n.value} value={n.value}>{n.label}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </details>
              );
            })}
          </div>
        )}
        {errores.length > 0 && <p className="px-4 text-sm text-red-700">{errores.join(" ")}</p>}
        <div className="flex items-center gap-2 px-4 pb-4">
          {editandoId ? (
            <>
              <Button onClick={guardar} disabled={ocupado}>Guardar cambios</Button>
              <Button variant="secondary" onClick={cancelarEdicion} disabled={ocupado}>Cancelar</Button>
            </>
          ) : (
            <Button onClick={guardar} disabled={ocupado}>
              <UserPlus size={16} /> Registrar e imprimir formulario
            </Button>
          )}
        </div>
      </Card>

      {mensaje && <p className={cn("rounded-lg px-3 py-2 text-sm", mensaje.tipo === "ok" ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-800")}>{mensaje.texto}</p>}

      <Card>
        <CardHeader title="Accesos registrados" subtitle={cargando ? "Cargando…" : `${lista.length} registro(s). Nunca se borran: los ceses quedan en el historial.`} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-slate-500">
                <th className="px-3 py-2">Nombre</th>
                <th className="px-3 py-2">DNI</th>
                <th className="px-3 py-2">Correo</th>
                <th className="px-3 py-2">Módulo</th>
                <th className="px-3 py-2">Inicio · Cese</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((a) => {
                const est = ESTADOS_ACCESO[a.estado];
                return (
                  <tr key={a.id} className="border-b align-top">
                    <td className="px-3 py-2 font-medium">{a.nombre_completo}<div className="text-xs text-slate-500">{a.puesto}</div></td>
                    <td className="px-3 py-2">{a.dni}</td>
                    <td className="px-3 py-2">{a.correo}</td>
                    <td className="px-3 py-2">
                      {nombreModuloAcceso(a.modulo)}
                      {(a.modulos_extra ?? []).length > 0 && <div className="text-xs text-slate-500">+ {(a.modulos_extra ?? []).map(nombreModuloAcceso).join(", ")}</div>}
                    </td>
                    <td className="px-3 py-2">{fechaCorta(a.fecha_inicio)} · {fechaCorta(a.fecha_cese)}</td>
                    <td className="px-3 py-2"><span className={cn("rounded-full px-2 py-0.5 text-xs", est.clase)}>{est.nombre}</span></td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        <Button size="sm" variant="secondary" onClick={() => imprimirFormularioAcceso(a)}><Printer size={13} /> Formulario</Button>
                        {a.estado !== "cesada" && <Button size="sm" variant="secondary" onClick={() => editar(a)} disabled={ocupado}>Editar</Button>}
                        {a.estado === "pendiente_firma" && <Button size="sm" onClick={() => accion(a, "firma")} disabled={ocupado}>Firmado</Button>}
                        {a.estado !== "cesada" && a.estado !== "pendiente_firma" && (
                          <Button size="sm" variant="secondary" onClick={() => generarEnlace(a)} disabled={ocupado}>Enlace de contraseña</Button>
                        )}
                        {a.estado === "activa" && <Button size="sm" variant="secondary" onClick={() => accion(a, "suspender")} disabled={ocupado}>Suspender</Button>}
                        {a.estado === "suspendida" && <Button size="sm" variant="secondary" onClick={() => accion(a, "reactivar")} disabled={ocupado}>Reactivar</Button>}
                        {(a.estado === "activa" || a.estado === "suspendida") && <Button size="sm" variant="secondary" onClick={() => accion(a, "cesar")} disabled={ocupado}>Cesar</Button>}
                      </div>
                      {enlaces[a.id] && (
                        <div className="mt-2 flex items-center gap-1">
                          <input readOnly className="w-full rounded border px-2 py-1 text-xs" value={enlaces[a.id]} onFocus={(e) => e.currentTarget.select()} />
                          <button type="button" className="rounded p-1 hover:bg-slate-100" title="Copiar" onClick={() => void navigator.clipboard?.writeText(enlaces[a.id])}><Copy size={14} /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!cargando && lista.length === 0 && (
                <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">Todavía no hay accesos registrados.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
