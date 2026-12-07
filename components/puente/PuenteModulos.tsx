"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Inbox, Paperclip, Send, ShieldAlert } from "lucide-react";
import { ErpStatsCard, ErpTable, ErpTd } from "@/components/erp";
import { Button, Field, Input, Modal, Select, Textarea, ejecutarAsync, toast } from "@/components/ui";
import { abrirArchivo, subirBaucher } from "@/lib/storage";
import {
  LIMITES,
  MODULOS_ORIGEN,
  NOMBRE_MODULO_PUENTE,
  REGLAS,
  atenderEnvio,
  destinosDe,
  enviarPorPuente,
  etiquetaTipo,
  tiposDe,
  usePuente,
  type EnvioPuente,
  type ModuloPuente,
  type NuevoEnvio,
} from "@/lib/puente";

// Puente entre módulos (Williams, 2026-12-07): bandeja única de solicitudes, órdenes y avisos entre Comercial,
// Logística y Almacén, Producción y Finanzas, con los límites de lib/puente.ts (la base los vuelve a validar).
// Cada envío guarda quién lo envió y quién lo atendió por su nombre. Nada se borra.

type Vista = "recibidas" | "enviadas" | "nuevo" | "limites";

const fechaHora = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short" }) : "-");
const COLOR_ESTADO: Record<string, string> = { ENVIADA: "text-[#fbbf24]", RECIBIDA: "text-[#60a5fa]", ATENDIDA: "text-[#34d399]", RECHAZADA: "text-[#ff6a5f]" };

export function PuenteModulos() {
  const { modulo, envios, cargando, error, recargar } = usePuente();
  const params = useSearchParams();
  const [vista, setVista] = useState<Vista>("recibidas");
  const [abierto, setAbierto] = useState<EnvioPuente | null>(null);
  const [respuesta, setRespuesta] = useState("");
  const esSoporte = modulo === "SOPORTE";
  const soloMira = modulo === "GERENCIA";
  const miOrigen: ModuloPuente | null = modulo && modulo !== "SOPORTE" && modulo !== "GERENCIA" ? modulo : null;

  // Formulario
  const [origen, setOrigen] = useState<ModuloPuente>("COMERCIAL");
  const [f, setF] = useState<Omit<NuevoEnvio, "origen">>({ destino: "LOGISTICA", tipo: "", asunto: "" });
  const [subiendo, setSubiendo] = useState(false);
  const origenEfectivo: ModuloPuente = miOrigen ?? origen;
  const destinos = destinosDe(origenEfectivo);
  const tipos = tiposDe(origenEfectivo, f.destino);
  const regla = REGLAS.find((x) => x.origen === origenEfectivo && x.destino === f.destino && x.tipo === f.tipo);

  useEffect(() => {
    if (!destinos.includes(f.destino)) setF((x) => ({ ...x, destino: destinos[0], tipo: "" }));
    else if (f.tipo && !tipos.some((t) => t.tipo === f.tipo)) setF((x) => ({ ...x, tipo: "" }));
  }, [origenEfectivo, f.destino, f.tipo, destinos, tipos]);

  // Aviso de la campana: /puente?id=… abre el envío
  useEffect(() => {
    const id = params.get("id");
    if (id && envios.length) {
      const e = envios.find((x) => x.id === id);
      if (e) setAbierto(e);
    }
  }, [params, envios]);

  const recibidas = useMemo(() => envios.filter((e) => esSoporte || soloMira || e.destino === modulo), [envios, modulo, esSoporte, soloMira]);
  const enviadas = useMemo(() => envios.filter((e) => esSoporte || soloMira || e.origen === modulo), [envios, modulo, esSoporte, soloMira]);
  const porAtender = recibidas.filter((e) => e.estado === "ENVIADA" || e.estado === "RECIBIDA");
  const lista = vista === "enviadas" ? enviadas : recibidas;

  const adjuntar = async (archivo?: File) => {
    if (!archivo) return;
    setSubiendo(true);
    try {
      const { ref } = await subirBaucher(archivo, "puente");
      setF((x) => ({ ...x, adjuntoRef: ref, adjuntoNombre: archivo.name }));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSubiendo(false);
    }
  };

  const enviar = async () => {
    const ok = await ejecutarAsync(async () => {
      const r = await enviarPorPuente({ ...f, origen: origenEfectivo });
      toast(`${r.numero} enviado a ${NOMBRE_MODULO_PUENTE[r.destino]}`);
    }, "Envío registrado");
    if (ok) {
      setF({ destino: f.destino, tipo: "", asunto: "" });
      setVista("enviadas");
      recargar();
    }
  };

  const atender = async (estado: "RECIBIDA" | "ATENDIDA" | "RECHAZADA") => {
    if (!abierto) return;
    const ok = await ejecutarAsync(() => atenderEnvio(abierto.id, estado, respuesta), `${abierto.numero}: ${estado.toLowerCase()}`);
    if (ok) {
      setAbierto(null);
      setRespuesta("");
      recargar();
    }
  };
  const puedeAtender = !!abierto && (esSoporte || abierto.destino === modulo) && (abierto.estado === "ENVIADA" || abierto.estado === "RECIBIDA");

  return (
    <div className="w-full space-y-4 text-white">
      <header className="rounded-xl border border-white/[0.08] glass-card px-5 py-4">
        <h1 className="text-2xl font-bold uppercase">Puente entre módulos</h1>
        <p className="text-[13px] text-[#9CA3AF]">
          Solicitudes, órdenes y avisos entre Comercial, Logística y Almacén, Producción y Finanzas. Cada módulo solo envía lo que tiene permitido y queda
          registrado quién envió y quién atendió.
          {modulo && ` Usted entra como: ${NOMBRE_MODULO_PUENTE[modulo]}.`}
        </p>
      </header>

      {error && <p className="rounded-lg border border-[#fbbf24]/40 bg-[#fbbf24]/10 px-4 py-3 text-[13px] text-[#fbbf24]">{error}</p>}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ErpStatsCard icono={<Inbox size={18} />} titulo="Por atender" valor={String(porAtender.length)} alerta={porAtender.length > 0} />
        <ErpStatsCard icono={<Send size={18} />} titulo="Enviados" valor={String(enviadas.length)} />
        <ErpStatsCard icono={<ShieldAlert size={18} />} titulo="Tipos permitidos" valor={String(miOrigen ? REGLAS.filter((x) => x.origen === miOrigen).length : REGLAS.length)} />
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["recibidas", "Recibidas"],
            ["enviadas", "Enviadas"],
            ...(soloMira ? [] : [["nuevo", "Nuevo envío"]]),
            ["limites", "Límites"],
          ] as [Vista, string][]
        ).map(([v, t]) => (
          <button
            key={v}
            type="button"
            onClick={() => setVista(v)}
            className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold ${vista === v ? "grad-azul text-white" : "btn-glass text-[#D1D5DB]"}`}
          >
            {t}
          </button>
        ))}
      </div>

      {(vista === "recibidas" || vista === "enviadas") && (
        <ErpTable
          tarjetas
          head={["N°", "Fecha", "De", "Para", "Tipo", "Asunto", "Referencia", "Envió", "Estado"]}
          empty={!cargando && lista.length === 0}
          vacio={cargando ? "Cargando…" : vista === "recibidas" ? "No tiene envíos recibidos." : "Aún no ha enviado nada."}
        >
          {lista.map((e) => (
            <tr key={e.id} className="cursor-pointer" onClick={() => setAbierto(e)}>
              <ErpTd className="font-semibold">
                {e.numero}
                {e.prioridad === "URGENTE" && <span className="ml-1 text-[11px] font-bold text-[#ff6a5f]">URGENTE</span>}
              </ErpTd>
              <ErpTd>{fechaHora(e.creado_en)}</ErpTd>
              <ErpTd>{NOMBRE_MODULO_PUENTE[e.origen]}</ErpTd>
              <ErpTd>{NOMBRE_MODULO_PUENTE[e.destino]}</ErpTd>
              <ErpTd>{etiquetaTipo(e.tipo)}</ErpTd>
              <ErpTd>{e.asunto}</ErpTd>
              <ErpTd>{e.referencia ?? "-"}</ErpTd>
              <ErpTd>{e.creado_por_nombre ?? "-"}</ErpTd>
              <ErpTd className={`font-semibold ${COLOR_ESTADO[e.estado] ?? ""}`}>{e.estado}</ErpTd>
            </tr>
          ))}
        </ErpTable>
      )}

      {vista === "nuevo" && !soloMira && (
        <div className="space-y-3 rounded-xl border border-white/[0.08] glass-card p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="De (módulo que envía)">
              {esSoporte ? (
                <Select value={origen} onChange={(e) => setOrigen(e.target.value as ModuloPuente)} options={MODULOS_ORIGEN.map((m) => ({ value: m, label: NOMBRE_MODULO_PUENTE[m] }))} />
              ) : (
                <Input value={miOrigen ? NOMBRE_MODULO_PUENTE[miOrigen] : "Sin módulo asignado"} disabled />
              )}
            </Field>
            <Field label="Para">
              <Select
                value={f.destino}
                onChange={(e) => setF((x) => ({ ...x, destino: e.target.value as ModuloPuente, tipo: "" }))}
                options={destinos.map((m) => ({ value: m, label: NOMBRE_MODULO_PUENTE[m] }))}
              />
            </Field>
            <Field label="Tipo de documento (solo los permitidos)">
              <Select value={f.tipo} onChange={(e) => setF((x) => ({ ...x, tipo: e.target.value }))} placeholder="Elija…" options={tipos.map((t) => ({ value: t.tipo, label: t.etiqueta }))} />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Asunto" className="sm:col-span-2">
              <Input value={f.asunto} onChange={(e) => setF((x) => ({ ...x, asunto: e.target.value }))} placeholder="Ej. Despachar 2 chancadoras a Minera X" />
            </Field>
            <Field label={regla?.exigeReferencia ? "N° de documento (obligatorio)" : "N° de documento (opcional)"} hint="OC, NP, OD, OP, factura…">
              <Input value={f.referencia ?? ""} onChange={(e) => setF((x) => ({ ...x, referencia: e.target.value }))} placeholder="OC-2026-0012" />
            </Field>
          </div>
          <Field label="Detalle">
            <Textarea value={f.detalle ?? ""} onChange={(e) => setF((x) => ({ ...x, detalle: e.target.value }))} />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Adjunto (opcional)" hint={f.adjuntoNombre ? `Adjunto: ${f.adjuntoNombre}` : subiendo ? "Subiendo…" : undefined}>
              <Input type="file" accept="image/*,application/pdf" disabled={subiendo} onChange={(e) => void adjuntar(e.target.files?.[0])} />
            </Field>
            <label className="flex items-center gap-2 pt-6 text-[13px]">
              <input type="checkbox" checked={f.prioridad === "URGENTE"} onChange={(e) => setF((x) => ({ ...x, prioridad: e.target.checked ? "URGENTE" : "NORMAL" }))} />
              Urgente
            </label>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => void enviar()} disabled={subiendo || !f.tipo || (!miOrigen && !esSoporte)}>
              <Send size={14} /> Enviar
            </Button>
          </div>
        </div>
      )}

      {vista === "limites" && (
        <div className="space-y-4">
          <ul className="space-y-1.5 rounded-xl border border-white/[0.08] glass-card p-5 text-[13px]">
            {LIMITES.map((l) => (
              <li key={l} className="flex gap-2">
                <ShieldAlert size={15} className="mt-0.5 shrink-0 text-[#fbbf24]" /> {l}
              </li>
            ))}
          </ul>
          <ErpTable tarjetas head={["De", "", "Para", "Puede enviar", "Exige N° de documento"]} empty={false}>
            {REGLAS.map((x) => (
              <tr key={`${x.origen}-${x.destino}-${x.tipo}`}>
                <ErpTd>{NOMBRE_MODULO_PUENTE[x.origen]}</ErpTd>
                <ErpTd>
                  <ArrowRight size={14} />
                </ErpTd>
                <ErpTd>{NOMBRE_MODULO_PUENTE[x.destino]}</ErpTd>
                <ErpTd>{x.etiqueta}</ErpTd>
                <ErpTd>{x.exigeReferencia ? "Sí" : "No"}</ErpTd>
              </tr>
            ))}
          </ErpTable>
        </div>
      )}

      <Modal open={!!abierto} onClose={() => setAbierto(null)} title={abierto ? `${abierto.numero} · ${etiquetaTipo(abierto.tipo)}` : ""} wide>
        {abierto && (
          <div className="space-y-3 text-[13px]">
            <p>
              <b>{NOMBRE_MODULO_PUENTE[abierto.origen]}</b> → <b>{NOMBRE_MODULO_PUENTE[abierto.destino]}</b> · {abierto.estado}
              {abierto.referencia && ` · ${abierto.referencia}`}
            </p>
            <p className="font-semibold">{abierto.asunto}</p>
            {abierto.detalle && <p className="whitespace-pre-wrap">{abierto.detalle}</p>}
            {abierto.adjunto_ref && (
              <button type="button" onClick={() => abrirArchivo(abierto.adjunto_ref!)} className="inline-flex items-center gap-1 text-[#2563eb] underline">
                <Paperclip size={13} /> {abierto.adjunto_nombre ?? "Ver adjunto"}
              </button>
            )}
            {abierto.respuesta && (
              <p className="rounded-lg bg-plomo-100 px-3 py-2">
                <b>Respuesta:</b> {abierto.respuesta}
              </p>
            )}
            <div>
              <p className="mb-1 font-semibold">Trazabilidad</p>
              <ul className="space-y-1">
                {(abierto.historial ?? []).map((h, i) => (
                  <li key={i}>
                    {fechaHora(h.fecha)} · <b>{h.accion}</b> · {h.persona} ({NOMBRE_MODULO_PUENTE[h.modulo as ModuloPuente] ?? h.modulo}){h.detalle ? ` · ${h.detalle}` : ""}
                  </li>
                ))}
              </ul>
            </div>
            {puedeAtender && (
              <div className="space-y-2 border-t border-plomo-200 pt-3">
                <Field label="Respuesta (obligatoria si rechaza)">
                  <Textarea value={respuesta} onChange={(e) => setRespuesta(e.target.value)} />
                </Field>
                <div className="flex flex-wrap justify-end gap-2">
                  {abierto.estado === "ENVIADA" && (
                    <Button variant="secondary" onClick={() => void atender("RECIBIDA")}>
                      Marcar recibida
                    </Button>
                  )}
                  <Button variant="danger" onClick={() => void atender("RECHAZADA")}>
                    Rechazar
                  </Button>
                  <Button onClick={() => void atender("ATENDIDA")}>Atendida</Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

export default PuenteModulos;
