"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Bell, ChevronDown, ChevronLeft, ClipboardList, Download, FileText, Lock, MessageSquare, Paperclip, Pin, PinOff, Search, Send, Users, Video, X } from "lucide-react";
import type { Sesion } from "@/lib/auth";
import { estiloSeccion } from "@/lib/seccionColor";
import { MAX_ADJUNTO, esAudio, esImagen, esVideo, puedeChatLogisticaSedes, sonarAlerta, tamanoLegible, useChatGlobal, type CanalChat, type Contacto, type MensajeChat } from "@/lib/chat";
import { enSucursal } from "@/lib/storage";
import { usePresencia } from "@/lib/presencia";
import { guardarArchivo } from "@/lib/guardarArchivo";
import { useNotifFlujo, abrirAviso, abiertoPor, type NotifFlujo } from "@/lib/notificacionesFlujo";
import { getSucursalActual } from "@/lib/sucursalActual";

/** Pestañas del chat: conversación, contactos (alias), solicitudes entre módulos y avisos del sistema. */
type Vista = "chat" | "contactos" | "solicitudes" | "avisos";
/** Módulos a los que se puede pedir algo (puente entre módulos). */
const NOMBRE_DESTINO: Record<string, string> = { LOGISTICA: "Logística", FINANZAS: "Finanzas", PRODUCCION: "Producción", COMERCIAL: "Comercial", GERENCIA: "Gerencia", ALMACEN: "Almacén" };
const nombreModulo = (c?: string | null) => (c ? (NOMBRE_DESTINO[c] ?? c) : "");
const MODULOS_DESTINO = ["LOGISTICA", "FINANZAS", "PRODUCCION", "COMERCIAL", "GERENCIA"] as const;

/** Evento para abrir la barra del chat desde cualquier pantalla: window.dispatchEvent(new Event(EV_ABRIR_CHAT)). */
export const EV_ABRIR_CHAT = "erp:abrir-chat";
export const ANCHO_CHAT = "lg:pl-[360px]";

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit", hour12: false });
const dia = (iso: string) => {
  const d = new Date(iso);
  const hoy = new Date();
  const ayer = new Date(Date.now() - 864e5);
  if (d.toDateString() === hoy.toDateString()) return "Hoy";
  if (d.toDateString() === ayer.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-PE", { weekday: "long", day: "2-digit", month: "long" });
};
/** Color fijo por persona (como en los grupos de WhatsApp). */
const COLORES = ["#b91c1c", "#1d4ed8", "#047857", "#b45309", "#7c3aed", "#0e7490", "#c2410c", "#be185d"];
const colorDe = (u: string) => COLORES[[...u].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORES.length];

/**
 * Chat grupal único de la empresa (pedido de Williams 2026-11-16): barra fija a la derecha en todos los módulos y
 * en Secocha, plegable. Texto, documentos y multimedia, mensajes fijados, videollamada (Jitsi Meet) y parpadeo
 * cuando hay mensajes sin leer. En celular es un botón flotante que abre el chat a pantalla completa.
 */
export function ChatGlobal({ sesion, modulo, abierto, setAbierto }: { sesion: Sesion; modulo: string; abierto: boolean; setAbierto: (v: boolean) => void }) {
  // Canales (Williams 2026-12-08): chat general de la sede + chat de Logística Arequipa ↔ Secocha
  const [canal, setCanal] = useState<CanalChat>("GENERAL");
  const [vista, setVista] = useState<Vista>("chat");
  // Conversación privada con un contacto (alias). null = chat de grupo.
  const [contacto, setContacto] = useState<Contacto | null>(null);
  const {
    mensajes,
    sinLeer,
    sinLeerCanal,
    sinLeerPorContacto,
    faltaTabla,
    urls,
    leidoHasta,
    contactos,
    solicitudes,
    pendientesMios,
    ultimoVisible,
    marcarSolicitudesVistas,
    miModulo,
    enviar,
    llamar,
    solicitar,
    atender,
    fijar,
    marcarLeido,
  } = useChatGlobal(sesion, modulo, canal, contacto?.id ?? null);
  const verCanales = puedeChatLogisticaSedes(sesion) && !contacto;
  /** Dónde va lo que se escribe: al contacto (privado) o al grupo. */
  const destinoEnvio: Partial<MensajeChat> = contacto ? { canal: "PRIVADO", destinatario_id: contacto.id } : {};
  const nombreGeneral = enSucursal() ? getSucursalActual().nombre : "Arequipa";
  const { items: avisos } = useNotifFlujo(true);
  const avisosSinLeer = avisos.filter((a) => !a.leida).length;
  const conectados = usePresencia(sesion, modulo, "erp-chat-presencia");
  const [texto, setTexto] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [verFijados, setVerFijados] = useState(false);
  const [abajo, setAbajo] = useState(true);
  const [visible, setVisible] = useState(true);
  const [movil, setMovil] = useState(false);
  const lista = useRef<HTMLDivElement>(null);
  const inputArchivo = useRef<HTMLInputElement>(null);
  const corteSinLeer = useRef<string | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const f = () => setMovil(mq.matches);
    f();
    mq.addEventListener("change", f);
    const vis = () => setVisible(document.visibilityState === "visible");
    vis();
    document.addEventListener("visibilitychange", vis);
    const abrir = () => setAbierto(true);
    window.addEventListener(EV_ABRIR_CHAT, abrir);
    return () => {
      mq.removeEventListener("change", f);
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener(EV_ABRIR_CHAT, abrir);
    };
  }, [setAbierto]);

  // Al abrir: recuerda dónde empezaban los no leídos (línea "N mensajes sin leer") y baja al final
  useEffect(() => {
    if (!abierto) {
      corteSinLeer.current = null;
      return;
    }
    requestAnimationFrame(() => lista.current?.scrollTo({ top: lista.current.scrollHeight }));
  }, [abierto]);
  // La línea "N mensajes sin leer" se fija con la lectura que había al abrir (no se mueve al marcar leído)
  useEffect(() => {
    if (abierto && corteSinLeer.current === null && leidoHasta) corteSinLeer.current = leidoHasta;
  }, [abierto, leidoHasta]);
  const bajarSiAbajo = () => {
    if (abajo) lista.current?.scrollTo({ top: lista.current.scrollHeight });
  };

  const ultimo = mensajes[mensajes.length - 1];
  // Mensaje nuevo: baja solo si ya estaba abajo (o si lo escribí yo)
  useEffect(() => {
    if (!abierto || !ultimo) return;
    if (abajo || ultimo.usuario === sesion.usuario) requestAnimationFrame(() => lista.current?.scrollTo({ top: lista.current.scrollHeight, behavior: "smooth" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ultimo?.id, abierto]);

  // Leído: chat abierto en la pestaña Chat, pestaña visible y lista abajo. Se marca TODO lo visible
  // (grupo, privados y solicitudes), así la alerta se apaga al abrir el chat y no solo en la conversación actual.
  useEffect(() => {
    if (abierto && visible && abajo && vista === "chat" && ultimoVisible && sinLeer > 0) void marcarLeido(ultimoVisible.creado);
  }, [abierto, visible, abajo, vista, ultimoVisible, sinLeer, marcarLeido]);

  // Solicitud abierta: deja de sonar y de parpadear hasta que se atienda
  useEffect(() => {
    if (abierto && visible && vista === "solicitudes") marcarSolicitudesVistas();
  }, [abierto, visible, vista, marcarSolicitudesVistas]);

  // Título de la pestaña del navegador parpadea con los no leídos (como WhatsApp Web)
  const total = sinLeer + pendientesMios.length + avisosSinLeer;
  useEffect(() => {
    if (!total) return;
    const base = document.title.replace(/^\(\d+\) /, "");
    let on = false;
    const t = setInterval(() => {
      on = !on;
      document.title = on ? `(${total}) ${base}` : base;
    }, 1000);
    return () => {
      clearInterval(t);
      document.title = base;
    };
  }, [total]);

  const fijados = useMemo(() => mensajes.filter((m) => m.fijado).sort((a, b) => (b.fijado_en ?? "").localeCompare(a.fijado_en ?? "")), [mensajes]);

  // Alerta hasta que se atiende: una solicitud pendiente para mi módulo suena cada 20 segundos
  useEffect(() => {
    if (!pendientesMios.length) return;
    const t = setInterval(sonarAlerta, 20000);
    return () => clearInterval(t);
  }, [pendientesMios.length]);

  const mandar = async (e?: FormEvent) => {
    e?.preventDefault();
    if (enviando || (!texto.trim() && !archivo)) return;
    setEnviando(true);
    const err = await enviar(texto, archivo, destinoEnvio);
    setEnviando(false);
    setError(err ?? "");
    if (!err) {
      setTexto("");
      setArchivo(null);
    }
  };
  const tecla = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void mandar();
    }
  };
  const elegir = (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_ADJUNTO) return setError("El archivo pasa de 50 MB.");
    setError("");
    setArchivo(f);
  };
  const videollamada = async () => {
    // Se abre antes del await para que el navegador no bloquee la ventana emergente
    const w = window.open("about:blank", "_blank");
    if (w) w.opener = null;
    const { url, error: err } = await llamar(destinoEnvio);
    if (w) w.location.href = url;
    else window.open(url, "_blank", "noopener");
    if (err) setError(err);
  };
  const irA = (id: string) => {
    setVerFijados(false);
    const el = document.getElementById(`chat-msg-${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.classList.add("chat-resaltado");
    setTimeout(() => el?.classList.remove("chat-resaltado"), 1600);
  };
  const cambiarFijado = async (m: MensajeChat) => {
    const err = await fijar(m.id, !m.fijado);
    if (err) setError(err);
  };

  // ── Plegado: pestaña vertical (PC) o botón flotante (celular); parpadea con mensajes sin leer
  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label={sinLeer ? `Abrir chat grupal: ${sinLeer} mensajes sin leer` : "Abrir chat grupal"}
        title="Chat grupal COMBOY VID"
        className={`chat-barra fixed z-30 flex items-center justify-center gap-2 text-white shadow-2xl print:hidden ${
          movil ? "bottom-20 left-4 h-14 w-14 rounded-full" : "left-0 top-1/2 h-auto w-11 -translate-y-1/2 flex-col rounded-r-2xl border border-l-0 px-1 py-4"
        } ${sinLeer ? "chat-parpadeo border-white/40 bg-[#e0001b]" : "border-white/[0.15] bg-[#9b0016] hover:bg-[#c4001c]"}`}
      >
        <MessageSquare size={movil ? 24 : 19} />
        {!movil && <span className="text-[11px] font-bold uppercase tracking-[0.2em] [writing-mode:vertical-rl] rotate-180">Chat grupal</span>}
        {sinLeer > 0 && (
          <span className={`${movil ? "absolute -right-1 -top-1" : ""} min-w-[22px] rounded-full bg-white px-1.5 text-center text-[11px] font-bold leading-[22px] text-[#ff2a5f]`}>{sinLeer > 99 ? "99+" : sinLeer}</span>
        )}
      </button>
    );
  }

  let diaPrevio = "";
  let lineaSinLeer = false;
  const corte = corteSinLeer.current ? Date.parse(corteSinLeer.current) : NaN;
  const nuevosAlAbrir = Number.isNaN(corte) ? 0 : mensajes.filter((m) => Date.parse(m.creado) > corte && m.usuario !== sesion.usuario).length;

  return (
    <aside
      aria-label="Chat grupal"
      data-sin-guardar
      style={estiloSeccion(1)}
      className={`chat-barra chat-rojo seccion fixed z-30 flex flex-col border print:hidden ${
        movil ? "inset-0 z-[75]" : "bottom-3 left-3 top-[76px] w-[340px] rounded-2xl shadow-2xl"
      }`}
    >
      {/* Encabezado */}
      <header className="flex items-center gap-2 px-3 pb-2 pt-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#c4001c]">
          <MessageSquare size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="seccion-titulo truncate text-[13px] font-bold uppercase tracking-wide">
            {contacto ? contacto.alias : canal === "LOGISTICA_SEDES" ? "Logística AQP ↔ Secocha" : "Chat grupal"}
          </p>
          <p className="flex items-center gap-1 truncate text-[11px] text-[#fecdd3]" title={conectados.map((c) => `${c.nombre || c.usuario} (${c.modulo})`).join(", ")}>
            <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" aria-hidden />
            {contacto ? (
              <>
                <Lock size={10} /> Privado · {contacto.modulo ?? "sin módulo"}
              </>
            ) : (
              <>
                <Users size={11} /> {conectados.length} en línea · {canal === "LOGISTICA_SEDES" ? "Logística de ambas sedes" : `sede ${nombreGeneral}`}
              </>
            )}
          </p>
        </div>
        <button type="button" onClick={videollamada} disabled={faltaTabla} title="Iniciar videollamada del grupo" aria-label="Iniciar videollamada" className="rounded-lg p-2 text-white hover:bg-white/[0.12] disabled:opacity-40">
          <Video size={19} />
        </button>
        <button type="button" onClick={() => setVerFijados((v) => !v)} title="Mensajes fijados" aria-label="Mensajes fijados" aria-pressed={verFijados} className={`relative rounded-lg p-2 hover:bg-white/[0.06] ${verFijados ? "text-[#00f2fe]" : "text-[#d4d4d8]"}`}>
          <Pin size={17} />
          {fijados.length > 0 && <span className="absolute right-0.5 top-0.5 rounded-full bg-[#0066ff] px-1 text-[9px] font-bold leading-[14px] text-white">{fijados.length}</span>}
        </button>
        <button type="button" onClick={() => setAbierto(false)} title="Ocultar chat" aria-label="Ocultar chat" className="rounded-lg p-2 text-[#d4d4d8] hover:bg-white/[0.06]">
          {movil ? <X size={19} /> : <ChevronLeft size={19} />}
        </button>
      </header>

      {/* Pestañas: chat, contactos (alias), solicitudes entre módulos y avisos del sistema */}
      <nav aria-label="Secciones del chat" className="mx-2 mb-2 grid grid-cols-4 gap-1 rounded-xl bg-black/25 p-1 text-[10px] font-bold uppercase tracking-wide">
        {(
          [
            ["chat", "Chat", MessageSquare, 0],
            ["contactos", "Contactos", Users, 0],
            ["solicitudes", "Solicitudes", ClipboardList, pendientesMios.length],
            ["avisos", "Avisos", Bell, avisosSinLeer],
          ] as [Vista, string, typeof Users, number][]
        ).map(([v, t, Icono, n]) => (
          <button
            key={v}
            type="button"
            onClick={() => {
              setVista(v);
              if (v === "chat") setContacto(null);
            }}
            aria-pressed={vista === v}
            className={`relative flex flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 ${vista === v ? "bg-white text-[#c4001c]" : "text-white hover:bg-white/[0.08]"}`}
          >
            <Icono size={14} />
            {t}
            {n > 0 && <span className={`absolute right-0.5 top-0.5 rounded-full px-1 text-[9px] text-white ${v === "solicitudes" ? "chat-parpadeo bg-[#f59e0b]" : "bg-[#0066ff]"}`}>{n}</span>}
          </button>
        ))}
      </nav>

      {/* Alerta de solicitudes sin atender para mi módulo: se mantiene hasta que alguien la atiende */}
      {pendientesMios.length > 0 && vista !== "solicitudes" && (
        <button type="button" onClick={() => setVista("solicitudes")} className="chat-parpadeo mx-2 mb-2 rounded-xl bg-[#f59e0b] px-3 py-2 text-left text-[12px] font-bold text-[#1f2937]">
          {pendientesMios.length === 1 ? "1 solicitud sin atender de otro módulo" : `${pendientesMios.length} solicitudes sin atender de otros módulos`} · ver
        </button>
      )}

      {verCanales && vista === "chat" && (
        <div className="mx-2 mb-2 grid grid-cols-2 gap-1 rounded-xl bg-black/25 p-1 text-[11px] font-bold uppercase tracking-wide">
          {(
            [
              ["GENERAL", `General ${nombreGeneral}`],
              ["LOGISTICA_SEDES", "Logística AQP ↔ SEC"],
            ] as [CanalChat, string][]
          ).map(([c, t]) => (
            <button
              key={c}
              type="button"
              onClick={() => setCanal(c)}
              aria-pressed={canal === c}
              className={`relative rounded-lg px-2 py-1.5 ${canal === c ? "bg-white text-[#c4001c]" : "text-white hover:bg-white/[0.08]"}`}
            >
              {t}
              {canal !== c && sinLeerCanal(c) > 0 && <span className="ml-1 rounded-full bg-[#0066ff] px-1.5 text-[9px] text-white">{sinLeerCanal(c)}</span>}
            </button>
          ))}
        </div>
      )}

      {/* Último fijado (como WhatsApp) */}
      {fijados.length > 0 && !verFijados && (
        <button type="button" onClick={() => irA(fijados[0].id)} className="mx-2 mb-2 flex items-center gap-2 rounded-xl border border-white/[0.12] bg-black/25 px-3 py-2 text-left hover:bg-black/35">
          <Pin size={14} className="shrink-0 text-[#fde68a]" />
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] font-bold uppercase tracking-wide text-[#fde68a]">Fijado{fijados.length > 1 ? ` · 1 de ${fijados.length}` : ""}</span>
            <span className="block truncate text-[12px] text-[#e4e4e7]">{resumen(fijados[0])}</span>
          </span>
        </button>
      )}

      {vista !== "chat" ? (
        <PanelExtra
          vista={vista}
          contactos={contactos}
          sinLeerPorContacto={sinLeerPorContacto}
          solicitudes={solicitudes}
          miUsuario={sesion.usuario}
          miModulo={miModulo}
          avisos={avisos}
          onContacto={(c) => {
            setContacto(c);
            setVista("chat");
          }}
          onSolicitar={solicitar}
          onAtender={async (id) => {
            const err = await atender(id);
            if (err) setError(err);
          }}
          onAviso={(a) => void abrirAviso(a)}
        />
      ) : verFijados ? (
        <div className="chat-claro mx-2 min-h-0 flex-1 space-y-2 overflow-y-auto rounded-2xl p-3">
          <p className="text-[12px] font-bold uppercase tracking-wide text-[#4b5563]">Mensajes fijados ({fijados.length})</p>
          {fijados.length === 0 && <p className="text-[12px] text-[#4b5563]">No hay mensajes fijados. Pase el mouse sobre un mensaje y toque el pin.</p>}
          {fijados.map((m) => (
            <div key={m.id} className="rounded-lg border border-[#d1d5db] bg-white p-2.5 shadow-sm">
              <button type="button" onClick={() => irA(m.id)} className="block w-full text-left">
                <span className="block text-[11px] font-semibold" style={{ color: colorDe(m.usuario) }}>
                  {m.nombre || m.usuario} · {dia(m.creado)} {hora(m.creado)}
                </span>
                <span className="mt-0.5 block break-words text-[13px] text-[#111827]">{resumen(m)}</span>
              </button>
              <span className="mt-1 flex items-center justify-between text-[10px] text-[#6b7280]">
                <span>Fijado por {m.fijado_por || "—"}</span>
                <button type="button" onClick={() => cambiarFijado(m)} className="inline-flex items-center gap-1 text-[#b91c1c] hover:underline">
                  <PinOff size={11} /> Desfijar
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div
          ref={lista}
          onScroll={(e) => {
            const el = e.currentTarget;
            setAbajo(el.scrollHeight - el.scrollTop - el.clientHeight < 60);
          }}
          className="chat-fondo chat-claro relative mx-2 min-h-0 flex-1 overflow-y-auto rounded-2xl px-3 py-2 shadow-inner"
        >
          {faltaTabla && (
            <p className="my-2 rounded-lg bg-white px-3 py-2 text-[12px] italic text-[#4b5563]">Falta activar el chat: ejecute supabase/migrations/20261128_chat_global.sql en Supabase.</p>
          )}
          {!faltaTabla && mensajes.length === 0 && <p className="my-6 text-center text-[12px] text-[#4b5563]">Sin mensajes todavía. Escriba el primero.</p>}
          {mensajes.map((m) => {
            const d = dia(m.creado);
            const sepDia = d !== diaPrevio;
            diaPrevio = d;
            const mio = m.usuario === sesion.usuario;
            const sepNuevo = !lineaSinLeer && nuevosAlAbrir > 0 && !mio && Date.parse(m.creado) > corte;
            if (sepNuevo) lineaSinLeer = true;
            return (
              <div key={m.id}>
                {sepDia && (
                  <p className="my-2 text-center">
                    <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#4b5563] shadow-sm">{d}</span>
                  </p>
                )}
                {sepNuevo && (
                  <p className="my-2 text-center">
                    <span className="rounded-full bg-[#c4001c] px-3 py-0.5 text-[11px] font-bold text-white">
                      {nuevosAlAbrir} {nuevosAlAbrir === 1 ? "mensaje sin leer" : "mensajes sin leer"}
                    </span>
                  </p>
                )}
                <Burbuja m={m} mio={mio} url={m.adjunto_path ? urls[m.adjunto_path] : undefined} onFijar={() => cambiarFijado(m)} onCarga={bajarSiAbajo} />
              </div>
            );
          })}
        </div>
      )}

      {!abajo && !verFijados && (
        <button
          type="button"
          onClick={() => lista.current?.scrollTo({ top: lista.current.scrollHeight, behavior: "smooth" })}
          className={`absolute bottom-24 right-4 flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-semibold text-white shadow-lg ${sinLeer ? "chat-parpadeo bg-[#c4001c]" : "bg-[#374151]"}`}
        >
          <ChevronDown size={14} /> {sinLeer ? `${sinLeer} nuevos` : "Bajar"}
        </button>
      )}

      {/* Redactar */}
      <form onSubmit={mandar} className="p-2.5">
        {archivo && (
          <div className="mb-2 flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.05] px-2.5 py-1.5 text-[12px] text-white">
            <FileText size={15} className="shrink-0 text-[#7dd3fc]" />
            <span className="min-w-0 flex-1 truncate">{archivo.name}</span>
            <span className="text-[#a1a1aa]">{tamanoLegible(archivo.size)}</span>
            <button type="button" onClick={() => setArchivo(null)} aria-label="Quitar archivo" className="text-[#a1a1aa] hover:text-white">
              <X size={14} />
            </button>
          </div>
        )}
        <div className="flex items-end gap-1.5">
          <input ref={inputArchivo} type="file" hidden onChange={(e) => (elegir(e.target.files?.[0]), (e.target.value = ""))} />
          <button type="button" onClick={() => inputArchivo.current?.click()} disabled={faltaTabla} title="Adjuntar documento, foto, video o audio" aria-label="Adjuntar archivo" className="rounded-lg p-2 text-[#d4d4d8] hover:bg-white/[0.06] hover:text-white disabled:opacity-40">
            <Paperclip size={18} />
          </button>
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={tecla}
            onPaste={(e) => elegir(e.clipboardData.files?.[0])}
            rows={1}
            maxLength={2000}
            disabled={faltaTabla}
            placeholder={archivo ? "Agregar un comentario…" : "Escriba un mensaje"}
            aria-label="Mensaje para el chat grupal"
            className="max-h-32 min-h-[38px] min-w-0 flex-1 resize-none rounded-2xl border border-white/[0.12] bg-black/30 px-3.5 py-2 text-[13px] text-white placeholder:text-[#fca5a5]/70 focus:border-white focus:outline-none"
          />
          <button type="submit" disabled={enviando || (!texto.trim() && !archivo)} aria-label="Enviar" className="rounded-full bg-white p-2.5 text-[#c4001c] disabled:opacity-50">
            <Send size={16} />
          </button>
        </div>
        {error && <p className="mt-1 text-[11px] text-[#fca5a5]">{error}</p>}
      </form>
    </aside>
  );
}

function resumen(m: MensajeChat): string {
  if (m.tipo === "llamada") return "📹 Videollamada";
  if (m.adjunto_path) return `${esImagen(m) ? "📷" : esVideo(m) ? "🎬" : esAudio(m) ? "🎵" : "📄"} ${m.texto || m.adjunto_nombre || "Archivo"}`;
  return m.texto;
}

function Burbuja({ m, mio, url, onFijar, onCarga }: { m: MensajeChat; mio: boolean; url?: string; onFijar: () => void; onCarga: () => void }) {
  return (
    <div id={`chat-msg-${m.id}`} className={`group my-1 flex ${mio ? "justify-end" : "justify-start"} rounded-lg transition-colors`}>
      <div className={`relative max-w-[85%] rounded-xl px-2.5 py-1.5 shadow ${mio ? "rounded-tr-sm bg-[#d6e6ff]" : "rounded-tl-sm bg-white"} ${m.fijado ? "ring-2 ring-[#f59e0b]" : ""}`}>
        <span className="flex items-baseline gap-1.5">
          <span className="truncate text-[12px] font-semibold" style={{ color: colorDe(m.usuario) }} title={m.nombre ?? undefined}>
            {m.alias || m.nombre || m.usuario}
          </span>
          {m.modulo && <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-[#6b7280]">{m.modulo}</span>}
        </span>
        {m.canal === "SOLICITUD" && (
          <span className={`mb-1 mt-0.5 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${m.atendida ? "bg-[#dcfce7] text-[#166534]" : "bg-[#fef3c7] text-[#92400e]"}`}>
            <ClipboardList size={11} />
            {m.atendida ? `Atendida por ${m.atendida_por ?? "—"}` : `Pedido a ${nombreModulo(m.destino_modulo)}`}
          </span>
        )}
        {m.tipo === "llamada" ? (
          <span className="my-1 flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#dcfce7] text-[#15803d]">
              <Video size={16} />
            </span>
            <span className="text-[13px] font-semibold text-[#111827]">
              Videollamada del grupo
              <a href={m.texto} target="_blank" rel="noopener noreferrer" className="mt-0.5 block w-fit rounded-md bg-[#22c55e] px-2.5 py-0.5 text-[12px] font-bold text-white hover:bg-[#16a34a]">
                Unirse
              </a>
            </span>
          </span>
        ) : (
          <>
            {m.adjunto_path && <Adjunto m={m} url={url} onCarga={onCarga} />}
            {m.texto && <span className="block whitespace-pre-wrap break-words text-[13px] leading-snug text-[#111827]">{m.texto}</span>}
          </>
        )}
        <span className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-[#6b7280]">
          {m.fijado && <Pin size={10} className="text-[#d97706]" aria-label="Fijado" />}
          {hora(m.creado)}
        </span>
        <button
          type="button"
          onClick={onFijar}
          title={m.fijado ? "Desfijar" : "Fijar mensaje"}
          aria-label={m.fijado ? "Desfijar mensaje" : "Fijar mensaje"}
          className={`absolute top-1 ${mio ? "-left-7" : "-right-7"} rounded-md p-1 text-[#6b7280] opacity-60 hover:bg-black/[0.06] hover:text-[#c4001c] focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100`}
        >
          {m.fijado ? <PinOff size={13} /> : <Pin size={13} />}
        </button>
      </div>
    </div>
  );
}

function Adjunto({ m, url, onCarga }: { m: MensajeChat; url?: string; onCarga: () => void }) {
  if (!url) return <span className="my-1 block h-10 w-40 animate-pulse rounded-lg bg-black/10" aria-label="Cargando archivo" />;
  if (esImagen(m))
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="my-1 block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={m.adjunto_nombre ?? "Imagen"} className="max-h-60 w-full rounded-lg object-cover" onLoad={onCarga} />
      </a>
    );
  if (esVideo(m)) return <video src={url} controls preload="metadata" onLoadedMetadata={onCarga} className="my-1 max-h-60 w-full rounded-lg" />;
  if (esAudio(m)) return <audio src={url} controls preload="metadata" className="my-1 w-56 max-w-full" />;
  return (
    <div className="my-1 flex items-center gap-2 rounded-lg bg-[#f3f4f6] px-2.5 py-2 hover:bg-[#e5e7eb]">
      <a href={url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-2" title="Abrir">
      <FileText size={22} className="shrink-0 text-[#c4001c]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-semibold text-[#111827]">{m.adjunto_nombre}</span>
        <span className="block text-[10px] uppercase text-[#6b7280]">
          {(m.adjunto_nombre?.split(".").pop() ?? "").slice(0, 5)} · {tamanoLegible(m.adjunto_bytes)}
        </span>
      </span>
      </a>
      {/* Guardar como: elegir la carpeta de la PC */}
      <button
        type="button"
        title="Guardar en la PC"
        aria-label={`Guardar ${m.adjunto_nombre ?? "archivo"}`}
        onClick={() => void guardarArchivo(m.adjunto_nombre || "archivo", async () => (await fetch(url)).blob()).catch(() => window.open(url, "_blank", "noopener"))}
        className="shrink-0 rounded-md p-1 text-[#4b5563] hover:bg-black/[0.08] hover:text-[#111827]"
      >
        <Download size={15} />
      </button>
    </div>
  );
}

/** Contactos (alias), solicitudes entre módulos y avisos del sistema, dentro del mismo chat. */
function PanelExtra({
  vista,
  contactos,
  sinLeerPorContacto,
  solicitudes,
  miUsuario,
  miModulo,
  avisos,
  onContacto,
  onSolicitar,
  onAtender,
  onAviso,
}: {
  vista: Vista;
  contactos: Contacto[];
  sinLeerPorContacto: (id: string) => number;
  solicitudes: MensajeChat[];
  miUsuario: string;
  miModulo: string | null;
  avisos: NotifFlujo[];
  onContacto: (c: Contacto) => void;
  onSolicitar: (destino: string, texto: string) => Promise<string | null>;
  onAtender: (id: string) => Promise<void>;
  onAviso: (a: NotifFlujo) => void;
}) {
  const router = useRouter();
  const [buscar, setBuscar] = useState("");
  const [destino, setDestino] = useState<string>(miModulo === "FINANZAS" ? "LOGISTICA" : "FINANZAS");
  const [detalle, setDetalle] = useState("");
  const [err, setErr] = useState("");
  const [enviando, setEnviando] = useState(false);

  const q = buscar.trim().toLowerCase();
  const filtrados = contactos.filter((c) => !q || `${c.alias} ${c.nombre ?? ""}`.toLowerCase().includes(q));
  const destinos = MODULOS_DESTINO.filter((m) => m !== miModulo);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    const error = await onSolicitar(destino, detalle);
    setEnviando(false);
    setErr(error ?? "");
    if (!error) setDetalle("");
  };

  if (vista === "contactos")
    return (
      <div className="chat-claro mx-2 min-h-0 flex-1 space-y-2 overflow-y-auto rounded-2xl p-3">
        <label className="flex items-center gap-2 rounded-lg border border-[#d1d5db] bg-white px-2.5 py-2 text-[#4b5563]">
          <Search size={14} />
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar alias o nombre" className="min-w-0 flex-1 bg-transparent text-[13px] text-[#111827] outline-none" />
        </label>
        <p className="text-[11px] text-[#4b5563]">Escriba a cualquier persona por su alias, como en WhatsApp. El mensaje privado solo lo ven ustedes dos.</p>
        {filtrados.length === 0 && <p className="text-[12px] text-[#4b5563]">No hay contactos con ese nombre.</p>}
        {filtrados.map((c) => {
          const n = sinLeerPorContacto(c.id);
          return (
            <button key={c.id} type="button" onClick={() => onContacto(c)} className="flex w-full items-center gap-2.5 rounded-lg bg-white p-2 text-left shadow-sm hover:bg-[#f3f4f6]">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#c4001c] text-[12px] font-bold text-white">{c.alias.slice(0, 2).toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-[#111827]">{c.alias}</span>
                <span className="block truncate text-[11px] text-[#6b7280]">
                  {c.nombre ?? ""} · {nombreModulo(c.modulo) || "sin módulo"}
                </span>
              </span>
              {n > 0 && <span className="rounded-full bg-[#0066ff] px-1.5 text-[11px] font-bold text-white">{n}</span>}
            </button>
          );
        })}
      </div>
    );

  if (vista === "solicitudes")
    return (
      <div className="chat-claro mx-2 min-h-0 flex-1 space-y-2 overflow-y-auto rounded-2xl p-3">
        <form onSubmit={enviar} className="space-y-2 rounded-xl border border-[#d1d5db] bg-white p-2.5">
          <p className="text-[12px] font-bold uppercase tracking-wide text-[#4b5563]">Nueva solicitud a otro módulo</p>
          <select value={destino} onChange={(e) => setDestino(e.target.value)} aria-label="Módulo que atiende" className="w-full rounded-lg border border-[#d1d5db] px-2 py-1.5 text-[13px] text-[#111827]">
            {destinos.map((m) => (
              <option key={m} value={m}>
                {nombreModulo(m)}
              </option>
            ))}
          </select>
          <textarea value={detalle} onChange={(e) => setDetalle(e.target.value)} rows={3} maxLength={2000} placeholder="Ej.: Solicito pago de la OC-0123 a proveedor X por S/ 2,500" aria-label="Detalle de la solicitud" className="w-full resize-none rounded-lg border border-[#d1d5db] px-2 py-1.5 text-[13px] text-[#111827]" />
          {err && <p className="text-[11px] text-[#b91c1c]">{err}</p>}
          <button type="submit" disabled={enviando || !detalle.trim()} className="w-full rounded-lg bg-[#c4001c] px-3 py-2 text-[12px] font-bold uppercase tracking-wide text-white disabled:opacity-50">
            Enviar solicitud
          </button>
          <p className="text-[10px] text-[#6b7280]">La solicitud llega a todos los usuarios de ese módulo y suena hasta que alguien la atiende.</p>
        </form>

        <p className="pt-1 text-[12px] font-bold uppercase tracking-wide text-[#4b5563]">Solicitudes ({solicitudes.length})</p>
        {solicitudes.length === 0 && <p className="text-[12px] text-[#4b5563]">No hay solicitudes.</p>}
        {[...solicitudes].reverse().map((m) => {
          const para = m.destino_modulo === miModulo;
          return (
            <div key={m.id} className={`rounded-lg border bg-white p-2.5 shadow-sm ${!m.atendida && para ? "border-[#f59e0b]" : "border-[#d1d5db]"}`}>
              <span className="block text-[11px] font-semibold text-[#6b7280]">
                {m.alias || m.nombre || m.usuario} → {nombreModulo(m.destino_modulo)} · {dia(m.creado)} {hora(m.creado)}
              </span>
              <span className="mt-0.5 block whitespace-pre-wrap break-words text-[13px] text-[#111827]">{m.texto}</span>
              <span className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                {m.atendida ? (
                  <span className="font-semibold text-[#166534]">Atendida por {m.atendida_por ?? "—"}{m.atendida_en ? ` · ${hora(m.atendida_en)}` : ""}</span>
                ) : (
                  <span className="font-semibold text-[#92400e]">Pendiente</span>
                )}
                {!m.atendida && para && m.usuario !== miUsuario && (
                  <button type="button" onClick={() => void onAtender(m.id)} className="rounded-md bg-[#166534] px-2.5 py-1 font-bold text-white hover:bg-[#15803d]">
                    Atender
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </div>
    );

  // avisos del sistema (tabla notificaciones: flujo, REQ, OC, expedientes)
  return (
    <div className="chat-claro mx-2 min-h-0 flex-1 space-y-2 overflow-y-auto rounded-2xl p-3">
      <p className="text-[12px] font-bold uppercase tracking-wide text-[#4b5563]">Avisos del sistema</p>
      {avisos.length === 0 && <p className="text-[12px] text-[#4b5563]">No hay avisos.</p>}
      {avisos.slice(0, 60).map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => {
            onAviso(a);
            if (a.href) router.push(a.href);
          }}
          className={`block w-full rounded-lg border bg-white p-2.5 text-left shadow-sm hover:bg-[#f3f4f6] ${a.leida ? "border-[#e5e7eb] opacity-70" : "border-[#c4001c]"}`}
        >
          <span className="block text-[10px] font-bold uppercase tracking-wide text-[#6b7280]">
            {nombreModulo(a.modulo) || a.modulo} · {new Date(a.created_at).toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" })}
          </span>
          <span className="mt-0.5 block text-[13px] font-semibold text-[#111827]">{a.titulo}</span>
          {a.mensaje && <span className="block text-[12px] text-[#374151]">{a.mensaje}</span>}
          {a.leida && abiertoPor(a) && <span className="mt-1 block text-[10px] text-[#6b7280]">{abiertoPor(a)}</span>}
        </button>
      ))}
    </div>
  );
}
