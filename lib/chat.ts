"use client";

// Chat de COMBOY VID (components/chat/ChatGlobal.tsx). Canales:
//  · GENERAL: chat de la sede (Arequipa y Secocha separados)
//  · LOGISTICA_SEDES: Logística Arequipa ↔ Secocha
//  · PRIVADO: mensaje entre dos alias (como WhatsApp); solo lo ven quien envía y quien recibe
//  · SOLICITUD: pedido de un módulo a otro (p. ej. Logística pide pago a Finanzas); queda con alerta hasta que se atiende
// Tablas chat_mensajes y chat_leidos, funciones chat_fijar / chat_atender / chat_contactos y bucket chat-adjuntos:
// supabase/migrations/20261128_chat_global.sql, 20270127_secocha_productos_puente_chat.sql y 20270130_chat_privado_alias_solicitudes.sql.

import { useCallback, useEffect, useRef, useState } from "react";
import { AREAS_ERP, esDeMisAreas, type AreaERP } from "./areas";
import { nombreDelChat, type Sesion } from "./auth";
import { urlSala } from "./presencia";
import { createClient } from "./supabase/client";
import { getVistaSede } from "./storage";
import { esAdminSede, isAdmin } from "./permisosPlanta";
import { rolesDe } from "./permisos";

/** GENERAL = chat de la sede; LOGISTICA_SEDES = Logística entre sedes; PRIVADO = mensaje entre dos alias; SOLICITUD = pedido entre módulos. */
export type CanalChat = "GENERAL" | "LOGISTICA_SEDES" | "PRIVADO" | "SOLICITUD";

/** ¿Ve el chat de Logística entre sedes? La base lo vuelve a validar (chat_logistica_sedes). */
export const puedeChatLogisticaSedes = (sesion: Sesion | null): boolean =>
  !!sesion && (isAdmin(sesion) || esAdminSede(sesion) || rolesDe(sesion).some((r) => r === "logistica" || r === "almacen"));

/** ¿El mensaje es del canal que se está viendo? El general se filtra por la sede de la pantalla. */
export function enCanal(m: MensajeChat, canal: CanalChat): boolean {
  if ((m.canal ?? "GENERAL") !== canal) return false;
  if (canal !== "GENERAL" || !m.sede_id) return true;
  const v = getVistaSede();
  if (!v) return true;
  return v.modo === "sucursal" ? m.sede_id === v.propia : !v.ajenas.includes(m.sede_id);
}

export type TipoMensaje = "texto" | "archivo" | "llamada";

export interface MensajeChat {
  id: string;
  creado: string;
  user_id?: string | null;
  usuario: string;
  nombre: string | null;
  /** Alias de la cuenta (SQL 20270130), p. ej. LizCah_Finanzas */
  alias?: string | null;
  modulo: string | null;
  texto: string;
  tipo?: TipoMensaje | null;
  adjunto_path?: string | null;
  adjunto_nombre?: string | null;
  adjunto_mime?: string | null;
  adjunto_bytes?: number | null;
  fijado?: boolean | null;
  fijado_por?: string | null;
  fijado_en?: string | null;
  /** SQL 20270127 */
  canal?: CanalChat | null;
  sede_id?: string | null;
  /** SQL 20270130: PRIVADO → contacto; SOLICITUD → módulo que debe atenderla */
  destinatario_id?: string | null;
  destino_modulo?: string | null;
  /** SQL 20270310: el destino es un área (Almacén, Contabilidad…); false = solicitud anterior, por módulo */
  area_nueva?: boolean | null;
  atendida?: boolean | null;
  atendida_por?: string | null;
  atendida_en?: string | null;
}

export interface Contacto {
  id: string;
  alias: string;
  nombre: string | null;
  modulo: string | null;
}

/** Destinos de solicitudes mientras falte el SQL 20270310. */
const AREAS_ANTES: AreaERP[] = ["LOGISTICA", "FINANZAS", "PRODUCCION", "COMERCIAL", "GERENCIA"];

export const BUCKET_CHAT = "chat-adjuntos";
export const MAX_ADJUNTO = 50 * 1024 * 1024; // igual que file_size_limit del bucket
const ULTIMOS = 150;
const CLAVE_LEIDO_LOCAL = "erp-chat-global-leido";
const CLAVE_VISTAS_LOCAL = "erp-chat-solicitudes-vistas";
/** Columnas que solo existen con SQL 20270127 / 20270130: si faltan, el mensaje se guarda sin ellas (solo GENERAL). */
const COLUMNAS_NUEVAS = ["canal", "sede_id", "destinatario_id", "destino_modulo"];

const faltaSql = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42P01" || e.code === "42703" || e.code === "PGRST205" || e.code === "PGRST204" || /does not exist|schema cache|column|could not find/i.test(e.message ?? ""));

const nombreSeguro = (n: string) =>
  n
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .slice(-80) || "archivo";

export const esImagen = (m: MensajeChat) => !!m.adjunto_mime?.startsWith("image/");
export const esVideo = (m: MensajeChat) => !!m.adjunto_mime?.startsWith("video/");
export const esAudio = (m: MensajeChat) => !!m.adjunto_mime?.startsWith("audio/");

export function tamanoLegible(b?: number | null): string {
  if (!b) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toLocaleString("es-PE", { maximumFractionDigits: 1 })} MB`;
}

/** Alerta sonora corta (sin archivos): para mensajes entrantes y solicitudes sin atender. */
export function sonarAlerta(): void {
  try {
    const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctx = W.AudioContext ?? W.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const ganancia = ctx.createGain();
    osc.frequency.value = 880;
    ganancia.gain.value = 0.08;
    osc.connect(ganancia);
    ganancia.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    setTimeout(() => void ctx.close(), 400);
  } catch {
    /* sin audio: solo queda la alerta visual */
  }
}

const agregar = (l: MensajeChat[], m: MensajeChat) => {
  const i = l.findIndex((x) => x.id === m.id);
  if (i >= 0) {
    const copia = l.slice();
    copia[i] = { ...copia[i], ...m };
    return copia;
  }
  return [...l, m].sort((a, b) => a.creado.localeCompare(b.creado)).slice(-ULTIMOS * 3);
};

/**
 * Chat único de la empresa con alias, privados y solicitudes. `modulo`: etiqueta del módulo desde donde se escribe.
 * `privadoCon`: id del contacto si la conversación es privada. `leidoHasta` sale de chat_leidos (PC y celular).
 */
export function useChatGlobal(sesion: Sesion | null, modulo: string, canal: CanalChat = "GENERAL", privadoCon: string | null = null) {
  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const [faltaTabla, setFaltaTabla] = useState(false);
  const [leidoHasta, setLeidoHasta] = useState<string | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [miId, setMiId] = useState<string | null>(null);
  // Áreas del usuario (principal primero) y a cuáles puede pedir algo
  const [misAreas, setMisAreas] = useState<string[]>([]);
  const [areasDestino, setAreasDestino] = useState<AreaERP[]>(AREAS_ANTES);
  const [contactos, setContactos] = useState<Contacto[]>([]);
  // Solicitudes ya abiertas por esta persona (se guardan en el navegador)
  const [vistas, setVistas] = useState<Set<string>>(new Set());
  const pedidas = useRef(new Set<string>());
  const uid = useRef<string | null>(null);
  // Sin SQL 20270127 / 20270130 la columna nueva no existe: se guarda sin ella (ver enviar)
  const sinColumnasNuevas = useRef(false);

  useEffect(() => {
    if (!sesion) return;
    const sb = createClient();
    let vivo = true;
    void sb.auth.getSession().then(({ data }) => {
      uid.current = data.session?.user.id ?? null;
      if (vivo) setMiId(data.session?.user.id ?? null);
    });
    void sb.rpc("mis_areas").then(async ({ data, error }) => {
      if (!vivo) return;
      if (!error) {
        setMisAreas(Array.isArray(data) ? data.map(String) : []);
        setAreasDestino(AREAS_ERP);
        return;
      }
      // Falta el SQL 20270310: se sigue con el módulo de antes
      const { data: antes } = await sb.rpc("puente_mi_modulo");
      if (vivo) setMisAreas(typeof antes === "string" ? [antes] : []);
    });
    try {
      const guardadas = JSON.parse(window.localStorage.getItem(CLAVE_VISTAS_LOCAL) ?? "[]");
      if (Array.isArray(guardadas)) setVistas(new Set(guardadas.map(String)));
    } catch {
      /* sin datos guardados */
    }
    void sb.rpc("chat_contactos").then(({ data, error }) => {
      if (vivo && !error) setContactos((data ?? []) as Contacto[]);
    });
    void sb
      .from("chat_mensajes")
      .select("*")
      .order("creado", { ascending: false })
      .limit(ULTIMOS * 3)
      .then(({ data, error }) => {
        if (!vivo) return;
        if (error) {
          if (faltaSql(error)) setFaltaTabla(true);
          return;
        }
        setMensajes(((data ?? []) as unknown as MensajeChat[]).reverse());
      });
    void sb
      .from("chat_leidos")
      .select("leido_hasta")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!vivo) return;
        let local = "";
        try {
          local = window.localStorage.getItem(CLAVE_LEIDO_LOCAL) ?? "";
        } catch {
          /* almacenamiento bloqueado */
        }
        const remoto = !error ? ((data as { leido_hasta?: string } | null)?.leido_hasta ?? "") : "";
        // Primer uso: lo anterior cuenta como leído (no parpadea por el historial)
        setLeidoHasta((Date.parse(remoto) || 0) > (Date.parse(local) || 0) ? remoto : local || new Date().toISOString());
      });
    const canalRt = sb
      .channel("erp-chat-global")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_mensajes" }, (p) => {
        const m = p.new as MensajeChat;
        setMensajes((l) => agregar(l, m));
        // Alerta sonora de todo mensaje que llega de otro usuario
        if (m.usuario !== sesion.usuario) sonarAlerta();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_mensajes" }, (p) => setMensajes((l) => agregar(l, p.new as MensajeChat)))
      .subscribe();
    return () => {
      vivo = false;
      void sb.removeChannel(canalRt);
    };
  }, [sesion]);

  // Enlaces firmados (bucket privado) de los adjuntos que aún no tienen
  useEffect(() => {
    const faltan = mensajes.map((m) => m.adjunto_path).filter((p): p is string => !!p && !pedidas.current.has(p));
    if (!faltan.length) return;
    faltan.forEach((p) => pedidas.current.add(p));
    void createClient()
      .storage.from(BUCKET_CHAT)
      .createSignedUrls(faltan, 60 * 60 * 6)
      .then(({ data }) => {
        const nuevos: Record<string, string> = {};
        (data ?? []).forEach((d) => {
          if (d.path && d.signedUrl) nuevos[d.path] = d.signedUrl;
        });
        setUrls((u) => ({ ...u, ...nuevos }));
      });
  }, [mensajes]);

  const insertar = useCallback(
    async (fila: Partial<MensajeChat>): Promise<string | null> => {
      if (!sesion) return "Sin sesión";
      const v = getVistaSede();
      const sb = createClient();
      const completo: Record<string, unknown> = {
        usuario: sesion.usuario,
        nombre: nombreDelChat(sesion),
        modulo,
        texto: "",
        tipo: "texto",
        canal,
        ...(v?.modo === "sucursal" ? { sede_id: v.propia } : {}),
        ...fila,
      };
      let { data, error } = await sb.from("chat_mensajes").insert(completo).select("*").single();
      if (error?.code === "42703" && !sinColumnasNuevas.current) {
        // Falta correr 20270127 / 20270130: solo el grupo general se puede guardar así
        if (fila.canal === "PRIVADO" || fila.canal === "SOLICITUD") return "Falta correr supabase/migrations/20270130_chat_privado_alias_solicitudes.sql en Supabase.";
        sinColumnasNuevas.current = true;
        const basico = Object.fromEntries(Object.entries(completo).filter(([k]) => !COLUMNAS_NUEVAS.includes(k)));
        ({ data, error } = await sb.from("chat_mensajes").insert(basico).select("*").single());
      }
      if (error) return faltaSql(error) ? "Falta correr supabase/migrations/20261128_chat_global.sql en Supabase." : error.message;
      setMensajes((l) => agregar(l, data as unknown as MensajeChat));
      return null;
    },
    [sesion, modulo, canal]
  );

  /** Envía texto o archivo. `extra`: destino (PRIVADO con destinatario_id; SOLICITUD con destino_modulo). */
  const enviar = useCallback(
    async (texto: string, archivo?: File | null, extra: Partial<MensajeChat> = {}): Promise<string | null> => {
      const t = texto.trim().slice(0, 2000);
      if (!archivo) return t ? insertar({ ...extra, texto: t }) : null;
      if (archivo.size > MAX_ADJUNTO) return "El archivo pasa de 50 MB.";
      const sb = createClient();
      const id = uid.current ?? (await sb.auth.getSession()).data.session?.user.id;
      if (!id) return "Sin sesión";
      const path = `${id}/${Date.now()}-${nombreSeguro(archivo.name)}`;
      const { error } = await sb.storage.from(BUCKET_CHAT).upload(path, archivo, { contentType: archivo.type || undefined, upsert: false });
      if (error) return /bucket not found/i.test(error.message) ? "Falta correr supabase/migrations/20261128_chat_global.sql en Supabase." : error.message;
      return insertar({ ...extra, texto: t, tipo: "archivo", adjunto_path: path, adjunto_nombre: archivo.name, adjunto_mime: archivo.type || "application/octet-stream", adjunto_bytes: archivo.size });
    },
    [insertar]
  );

  /** Videollamada (Jitsi Meet): deja el aviso con el enlace en la conversación actual y devuelve la URL. */
  const llamar = useCallback(
    async (extra: Partial<MensajeChat> = {}): Promise<{ url: string; error: string | null }> => {
      const url = urlSala(`Chat ${new Date().toISOString().slice(0, 16)}`);
      const error = await insertar({ ...extra, tipo: "llamada", texto: url });
      return { url, error };
    },
    [insertar]
  );

  /** Solicitud a otro módulo (Logística → Finanzas, etc.): queda con alerta hasta que el módulo destino la atiende. */
  const solicitar = useCallback(
    (destinoModulo: string, texto: string): Promise<string | null> => {
      if (!texto.trim()) return Promise.resolve("Escriba el detalle de la solicitud.");
      return insertar({ canal: "SOLICITUD", destino_modulo: destinoModulo, texto: texto.trim().slice(0, 2000) });
    },
    [insertar]
  );

  const atender = useCallback(
    async (id: string): Promise<string | null> => {
      const { error } = await createClient().rpc("chat_atender", { p_id: id });
      if (error) return faltaSql(error) || /chat_atender/.test(error.message) ? "Falta correr supabase/migrations/20270130_chat_privado_alias_solicitudes.sql en Supabase." : error.message;
      const ahora = new Date().toISOString();
      setMensajes((l) => l.map((m) => (m.id === id ? { ...m, atendida: true, atendida_por: sesion ? nombreDelChat(sesion) : null, atendida_en: ahora } : m)));
      return null;
    },
    [sesion]
  );

  const fijar = useCallback(
    async (id: string, valor: boolean): Promise<string | null> => {
      const { error } = await createClient().rpc("chat_fijar", { p_id: id, p_fijar: valor });
      if (error) return faltaSql(error) || /chat_fijar/.test(error.message) ? "Falta correr supabase/migrations/20261128_chat_global.sql en Supabase." : error.message;
      const ahora = new Date().toISOString();
      setMensajes((l) => l.map((m) => (m.id === id ? { ...m, fijado: valor, fijado_por: valor ? (sesion ? nombreDelChat(sesion) : null) : null, fijado_en: valor ? ahora : null } : m)));
      return null;
    },
    [sesion]
  );

  const marcarLeido = useCallback(async (hasta: string) => {
    setLeidoHasta((v) => (v && Date.parse(v) >= Date.parse(hasta) ? v : hasta));
    try {
      window.localStorage.setItem(CLAVE_LEIDO_LOCAL, hasta);
    } catch {
      /* almacenamiento bloqueado */
    }
    const id = uid.current;
    if (id) await createClient().from("chat_leidos").upsert({ user_id: id, leido_hasta: hasta });
  }, []);

  const corte = leidoHasta ? Date.parse(leidoHasta) : NaN;
  const sinCorte = Number.isNaN(corte);
  // Lo que cada usuario ve lo filtra la base (RLS); aquí solo se separan las sedes del chat general
  const esNoLeido = (m: MensajeChat) => !sinCorte && Date.parse(m.creado) > corte && m.usuario !== sesion?.usuario;
  const sinLeer = mensajes.filter((m) => enCanal(m, (m.canal ?? "GENERAL") as CanalChat) && esNoLeido(m)).length;
  const sinLeerCanal = (c: CanalChat) => mensajes.filter((m) => enCanal(m, c) && esNoLeido(m)).length;
  const sinLeerPorContacto = (id: string) => mensajes.filter((m) => m.canal === "PRIVADO" && m.user_id === id && esNoLeido(m)).length;

  const delVista = privadoCon
    ? mensajes.filter((m) => m.canal === "PRIVADO" && ((m.user_id === miId && m.destinatario_id === privadoCon) || (m.user_id === privadoCon && m.destinatario_id === miId)))
    : mensajes.filter((m) => (m.canal ?? "GENERAL") === canal && enCanal(m, canal));

  // Todo lo que esta persona puede ver (grupo de su sede, privados y solicitudes): base del "sin leer"
  const todosVisibles = mensajes.filter((m) => enCanal(m, (m.canal ?? "GENERAL") as CanalChat));
  const ultimoVisible = todosVisibles[todosVisibles.length - 1];

  const solicitudes = mensajes.filter((m) => m.canal === "SOLICITUD");
  // Solicitud pendiente de mi módulo: suena hasta que se atiende o hasta que se abre (Williams 2026-12-14)
  const paraMi = useCallback((m: MensajeChat) => esDeMisAreas(m.destino_modulo, m.area_nueva, misAreas), [misAreas]);
  const pendientesMios = solicitudes.filter((m) => !m.atendida && paraMi(m) && !vistas.has(m.id));

  /** Marca las solicitudes pendientes como vistas: dejan de sonar y de parpadear (quedan en la lista hasta atenderlas). */
  const marcarSolicitudesVistas = useCallback(() => {
    const ids = solicitudes.filter((m) => !m.atendida && paraMi(m)).map((m) => m.id);
    if (!ids.length) return;
    setVistas((v) => {
      if (ids.every((id) => v.has(id))) return v; // nada nuevo: no re-renderiza
      const nuevo = new Set(v);
      ids.forEach((id) => nuevo.add(id));
      try {
        window.localStorage.setItem(CLAVE_VISTAS_LOCAL, JSON.stringify([...nuevo].slice(-500)));
      } catch {
        /* almacenamiento bloqueado */
      }
      return nuevo;
    });
  }, [solicitudes, paraMi]);

  return {
    mensajes: delVista,
    faltaTabla,
    urls,
    leidoHasta,
    sinLeer,
    sinLeerCanal,
    sinLeerPorContacto,
    contactos,
    solicitudes,
    pendientesMios,
    ultimoVisible,
    marcarSolicitudesVistas,
    miId,
    miArea: misAreas[0] ?? null,
    paraMi,
    areasDestino,
    enviar,
    llamar,
    solicitar,
    atender,
    fijar,
    marcarLeido,
  };
}
