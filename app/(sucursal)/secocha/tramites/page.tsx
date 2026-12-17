"use client";

// Registro de trámites vehiculares desde la sede Secocha. Lo ve el personal de Secocha; Arequipa lo trabaja en su lista.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Field, Input, Select } from "@/components/ui";
import { KEYS, useStore } from "@/lib/storage";
import type { ComprobanteVenta } from "@/lib/types";

const TIPOS = [
  { value: "TIVE", label: "Seguimiento TIVe (tarjeta de propiedad)" },
  { value: "PLACA", label: "Seguimiento placas (placa única nacional de rodaje)" },
];
const CATEGORIAS = [
  { value: "LINEAL", label: "Moto lineal" },
  { value: "CUATRIMOTO", label: "Cuatrimoto" },
  { value: "CARGUERA", label: "Moto carguera" },
  { value: "OTRO", label: "Otro vehículo" },
];

type Fila = { id: string; codigo: string; tipo: string; estado: string; placa: string; creado: string; dni: string };
const VACIO = {
  tipo: "TIVE", dni: "", nombre: "", celular: "", categoria: "", concesionario: "", modelo: "", vehiculo: "", color: "", anioFabricacion: "",
  motor: "", serie: "", serieChasis: "", vin: "", placa: "", dua: "", itemAduanas: "", boletaNumero: "", boletaRef: "", nota: "",
};

const sueltaMayus = (s: string) => s.toUpperCase();

export default function TramitesSecocha() {
  const comprobantes = useStore<ComprobanteVenta[]>(KEYS.COMPROBANTES, []);
  const [f, setF] = useState<Record<string, string>>(VACIO);
  const [busqueda, setBusqueda] = useState("");
  const [aviso, setAviso] = useState<{ tipo: "ok" | "error"; texto: string; id?: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));

  // Solo boletas de esta sede (el store ya filtra por la sede de la sesión)
  const boletas = comprobantes.filter((c) => c.tipo === "BOLETA" && c.numero);
  const resultados = busqueda.trim()
    ? boletas.filter((c) => `${c.numero} ${c.cliente} ${c.clienteDoc}`.toLowerCase().includes(busqueda.trim().toLowerCase())).slice(0, 8)
    : [];

  function elegirBoleta(c: ComprobanteVenta) {
    setF((p) => ({
      ...p,
      boletaNumero: c.numero,
      boletaRef: c.id,
      dni: p.dni || c.clienteDoc || "",
      nombre: p.nombre || (c.cliente ?? "").toUpperCase(),
    }));
    setBusqueda("");
  }

  async function cargarLista() {
    const r = await fetch("/api/sucursal/tramites", { cache: "no-store" });
    if (r.ok) setFilas((await r.json()) as Fila[]);
    else setFilas([]);
  }

  async function registrar() {
    setEnviando(true);
    setAviso(null);
    try {
      const r = await fetch("/api/sucursal/tramites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
      const j = (await r.json()) as { id?: string; codigo?: string; error?: string };
      if (!r.ok || !j.id) throw new Error(j.error ?? "No se pudo registrar.");
      setAviso({ tipo: "ok", texto: `Trámite ${j.codigo} registrado. Arequipa lo verá en su lista de trámites.`, id: j.id });
      setF(VACIO);
      void cargarLista();
    } catch (e) {
      setAviso({ tipo: "error", texto: (e as Error).message });
    } finally {
      setEnviando(false);
    }
  }

  // Carga la lista al abrir la página
  useEffect(() => {
    void cargarLista();
  }, []);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-fg">Registro de trámites vehiculares · Secocha</h1>
          <p className="text-sm text-plomo-600">Registre al cliente y su vehículo. El personal de Arequipa realiza el trámite.</p>
        </div>
        <Link className="text-sm text-primary hover:underline" href="/secocha">← Volver</Link>
      </div>

      <section className="rounded-xl border border-plomo-200 bg-surface shadow-card">
        <header className="border-b border-plomo-200 px-5 py-4 text-[15px] font-bold uppercase tracking-wide text-fg">Nuevo registro</header>
        <div className="space-y-5 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Trámite" className="sm:col-span-2">
              <Select value={f.tipo} onChange={(e) => set("tipo", e.target.value)} options={TIPOS} />
            </Field>

            <div className="sm:col-span-2 space-y-2">
              <span className="block text-xs font-medium text-plomo-600">Boleta de venta enlazada</span>
              {f.boletaNumero ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-plomo-200 bg-surface px-3 py-2 text-sm">
                  <span>Boleta <b>{f.boletaNumero}</b></span>
                  <button type="button" className="text-xs text-primary hover:underline" onClick={() => setF((p) => ({ ...p, boletaNumero: "", boletaRef: "" }))}>Quitar</button>
                </div>
              ) : (
                <>
                  <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por número, cliente o DNI" />
                  {resultados.length > 0 && (
                    <ul className="max-h-56 overflow-y-auto rounded-lg border border-plomo-200 bg-surface shadow-card">
                      {resultados.map((c) => (
                        <li key={c.id}>
                          <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-plomo-50" onClick={() => elegirBoleta(c)}>
                            <span><b>{c.numero}</b> · {c.cliente}</span>
                            <span className="text-xs text-plomo-500">{c.clienteDoc}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {busqueda.trim() && resultados.length === 0 && <p className="text-xs text-plomo-500">No hay boletas de Secocha con esa búsqueda.</p>}
                </>
              )}
            </div>

            <Field label="DNI del cliente"><Input inputMode="numeric" maxLength={8} value={f.dni} onChange={(e) => set("dni", e.target.value.replace(/\D/g, ""))} /></Field>
            <Field label="Nombres y apellidos"><Input value={f.nombre} onChange={(e) => set("nombre", sueltaMayus(e.target.value))} /></Field>
            <Field label="Celular (si es cliente nuevo)"><Input inputMode="tel" value={f.celular} onChange={(e) => set("celular", e.target.value)} placeholder="9 dígitos" /></Field>
            <Field label="Tipo de vehículo">
              <Select value={f.categoria} onChange={(e) => set("categoria", e.target.value)} options={CATEGORIAS} placeholder="Elegir…" />
            </Field>
            <Field label="Marca"><Input value={f.concesionario} onChange={(e) => set("concesionario", sueltaMayus(e.target.value))} placeholder="RONCO, ASYA, KATERS…" /></Field>
            <Field label="Modelo"><Input value={f.modelo} onChange={(e) => set("modelo", sueltaMayus(e.target.value))} /></Field>
            <Field label="Cilindrada y descripción"><Input value={f.vehiculo} onChange={(e) => set("vehiculo", e.target.value)} placeholder="Ej. 200cc" /></Field>
            <Field label="Color"><Input value={f.color} onChange={(e) => set("color", sueltaMayus(e.target.value))} /></Field>
            <Field label="Año de fabricación"><Input inputMode="numeric" maxLength={4} value={f.anioFabricacion} onChange={(e) => set("anioFabricacion", e.target.value.replace(/\D/g, ""))} placeholder="Ej. 2025" /></Field>
            <Field label="N.° de motor"><Input value={f.motor} onChange={(e) => set("motor", sueltaMayus(e.target.value))} /></Field>
            <Field label="N.° de serie"><Input value={f.serie} onChange={(e) => set("serie", sueltaMayus(e.target.value))} /></Field>
            <Field label="N.° de serie de chasis"><Input value={f.serieChasis} onChange={(e) => set("serieChasis", sueltaMayus(e.target.value))} /></Field>
            <Field label="VIN"><Input value={f.vin} onChange={(e) => set("vin", sueltaMayus(e.target.value))} /></Field>
            <Field label="Placa (si ya tiene)"><Input value={f.placa} onChange={(e) => set("placa", sueltaMayus(e.target.value))} placeholder="Ej. 1234-AB" /></Field>
            <Field label="DUA"><Input value={f.dua} onChange={(e) => set("dua", sueltaMayus(e.target.value))} /></Field>
            <Field label="Ítem de aduanas"><Input value={f.itemAduanas} onChange={(e) => set("itemAduanas", sueltaMayus(e.target.value))} /></Field>
            <Field label="Nota (opcional)" className="sm:col-span-2"><Input value={f.nota} onChange={(e) => set("nota", e.target.value)} /></Field>
          </div>

          {aviso && (
            <div className={`rounded-lg border px-3 py-2 text-sm ${aviso.tipo === "ok" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>
              {aviso.texto}
              {aviso.id && <a className="ml-2 font-semibold underline" href={`/api/sucursal/tramites/${aviso.id}/registro`} target="_blank" rel="noopener noreferrer">Descargar PDF</a>}
            </div>
          )}

          <div className="flex justify-end">
            <Button disabled={enviando} onClick={() => void registrar()}>{enviando ? "Registrando…" : "Registrar trámite"}</Button>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-plomo-200 bg-surface shadow-card">
        <header className="border-b border-plomo-200 px-5 py-4 text-[15px] font-bold uppercase tracking-wide text-fg">Registrados desde Secocha</header>
        <div className="overflow-x-auto p-5">
          {!filas || filas.length === 0 ? (
            <p className="text-sm text-plomo-500">Todavía no ha registrado trámites.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-plomo-500">
                <tr><th className="py-2 pr-3">Código</th><th className="py-2 pr-3">DNI</th><th className="py-2 pr-3">Placa</th><th className="py-2 pr-3">Estado</th><th className="py-2 pr-3">PDF</th></tr>
              </thead>
              <tbody>
                {filas.map((r) => (
                  <tr key={r.id} className="border-t border-plomo-100">
                    <td className="py-2 pr-3 font-semibold">{r.codigo}</td>
                    <td className="py-2 pr-3">{r.dni}</td>
                    <td className="py-2 pr-3">{r.placa || "—"}</td>
                    <td className="py-2 pr-3">{r.estado}</td>
                    <td className="py-2 pr-3"><a className="text-primary hover:underline" href={`/api/sucursal/tramites/${r.id}/registro`} target="_blank" rel="noopener noreferrer">Descargar</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
