// =====================================================================
// Servidor del PORTAL DE CLIENTES (comboyvid.com/clientes) y de los trámites vehiculares.
// La web (cPanel) solo muestra: el DNI, el código SMS, la sesión y los PDF los valida este ERP.
// Aunque alguien robara la clave de la web (PORTAL_API_KEY), sin el código SMS del cliente no
// puede leer ningún trámite ni documento.
//
// Variables de entorno (Vercel → Settings → Environment Variables), NUNCA en el repo:
//   PORTAL_API_KEY   clave larga compartida con la web (config.php privado del cPanel)
//   PORTAL_PEPPER    secreto para los hash de códigos y tokens (no cambiarlo después)
//   SMS_PROVEEDOR    twilio | infobip | prueba (prueba: no envía, se ve en /erp/tramites)
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN
//   TWILIO_VERIFY_SERVICE_SID  código de acceso del portal por Twilio Verify (servicio "COMBOY VID")
//   TWILIO_FROM (o TWILIO_MESSAGING_SERVICE_SID)  solo para los avisos de estado de trámite
//   INFOBIP_BASE_URL (xxxx.api.infobip.com), INFOBIP_API_KEY, INFOBIP_FROM
// =====================================================================

import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/erp-comercial/prisma";
import { createClient } from "@/lib/supabase/server";

// ---------------------------------------------------------------------
// Claves
// ---------------------------------------------------------------------
function pepper(): string {
  const p = process.env.PORTAL_PEPPER ?? "";
  if (p.length < 32) throw new Error("Falta PORTAL_PEPPER (mínimo 32 caracteres) en las variables de entorno.");
  return p;
}
export const hmac = (v: string) => createHmac("sha256", pepper()).update(v).digest("hex");
export const sha256 = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");

export function igualSeguro(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** La web debe enviar `Authorization: Bearer <PORTAL_API_KEY>`. */
export function claveWebValida(req: Request): boolean {
  const k = process.env.PORTAL_API_KEY ?? "";
  if (k.length < 32) return false;
  const h = req.headers.get("authorization") ?? "";
  return igualSeguro(h, `Bearer ${k}`);
}

export const nuevoCodigo = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
export const nuevoToken = () => randomBytes(32).toString("base64url");

// ---------------------------------------------------------------------
// Límites de intentos (anti fuerza bruta y anti gasto de SMS)
// ---------------------------------------------------------------------
export async function limiteExcedido(clave: string, max: number, segundos: number): Promise<boolean> {
  const n = await prisma.portalLimite.count({ where: { clave, createdAt: { gt: new Date(Date.now() - segundos * 1000) } } });
  return n >= max;
}
export async function limiteSumar(clave: string): Promise<void> {
  await prisma.portalLimite.create({ data: { clave } });
  if (Math.random() < 0.02) await prisma.portalLimite.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 2 * 86_400_000) } } });
}
export const claveLimite = (tipo: string, valor: string) => `${tipo}:${hmac(valor).slice(0, 32)}`;

// ---------------------------------------------------------------------
// Auditoría (inmutable en la base)
// ---------------------------------------------------------------------
export async function auditar(actor: string, accion: string, detalle = "", ip = ""): Promise<void> {
  try {
    await prisma.portalAuditoria.create({ data: { actor, accion, detalle: detalle.slice(0, 500), ip: ip.slice(0, 64) } });
  } catch (e) {
    console.error("auditoria portal", e);
  }
}

// ---------------------------------------------------------------------
// SMS
// ---------------------------------------------------------------------
export const smsModoPrueba = () => !["twilio", "infobip"].includes((process.env.SMS_PROVEEDOR ?? "").toLowerCase());

/** `numero` en formato 51XXXXXXXXX. Devuelve true si el proveedor lo aceptó. */
export async function enviarSms(numero: string, texto: string, actor: string): Promise<boolean> {
  const prov = (process.env.SMS_PROVEEDOR ?? "prueba").toLowerCase();
  try {
    if (prov === "twilio") {
      const sid = process.env.TWILIO_ACCOUNT_SID ?? "";
      const datos = new URLSearchParams({ To: `+${numero}`, Body: texto });
      if (process.env.TWILIO_MESSAGING_SERVICE_SID) datos.set("MessagingServiceSid", process.env.TWILIO_MESSAGING_SERVICE_SID);
      else datos.set("From", process.env.TWILIO_FROM ?? "");
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: "POST",
        headers: { Authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN ?? ""}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: datos,
      });
      if (!r.ok) console.error("Twilio", r.status, (await r.text()).slice(0, 300));
      return r.ok;
    }
    if (prov === "infobip") {
      const base = (process.env.INFOBIP_BASE_URL ?? "").replace(/^https?:\/\//, "").replace(/[^a-z0-9.\-]/gi, "");
      const r = await fetch(`https://${base}/sms/2/text/advanced`, {
        method: "POST",
        headers: { Authorization: `App ${process.env.INFOBIP_API_KEY ?? ""}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ messages: [{ destinations: [{ to: numero }], from: process.env.INFOBIP_FROM || "COMBOYVID", text: texto }] }),
      });
      if (!r.ok) console.error("Infobip", r.status, (await r.text()).slice(0, 300));
      return r.ok;
    }
    // Modo prueba: no se envía nada. El texto queda visible para el equipo en /erp/tramites.
    await auditar(actor, "sms_prueba", `+${numero}: ${texto}`);
    return true;
  } catch (e) {
    console.error("SMS", e);
    return false;
  }
}

// ---------------------------------------------------------------------
// Twilio Verify (código de acceso del portal). Twilio genera, envía, guarda y vence el código:
// en nuestra base NO se guarda ningún código.
// ---------------------------------------------------------------------
/** Verify activo: SMS_PROVEEDOR=twilio + TWILIO_VERIFY_SERVICE_SID. Si no, el portal usa el modo prueba. */
export const verifyActivo = () =>
  (process.env.SMS_PROVEEDOR ?? "").toLowerCase() === "twilio" && /^VA[0-9a-f]{32}$/i.test(process.env.TWILIO_VERIFY_SERVICE_SID ?? "");

/** Normaliza cualquier celular peruano a E.164 (+519XXXXXXXX). null si no es un celular válido. */
export function e164Peru(t: string | null | undefined): string | null {
  let d = (t ?? "").replace(/\D/g, "");
  if (d.startsWith("0051")) d = d.slice(2);
  if (d.length === 9) d = `51${d}`;
  return /^519\d{8}$/.test(d) ? `+${d}` : null;
}

export type ResultadoVerify =
  | { ok: true; aprobado: boolean }
  | { ok: false; motivo: "numero_invalido" | "expirado" | "intentos_excedidos" | "envios_excedidos" | "config" | "servicio"; mensaje: string };

/** Mensajes en español para los errores de Twilio Verify. */
const MENSAJES_VERIFY: Record<Exclude<ResultadoVerify, { ok: true }>["motivo"], string> = {
  numero_invalido: "El número de celular registrado no es válido. Comuníquese con nosotros por WhatsApp 983 148 798 para actualizarlo.",
  expirado: "El código expiró o ya fue usado. Solicite un código nuevo.",
  intentos_excedidos: "Superó el número de intentos para este código. Solicite un código nuevo.",
  envios_excedidos: "Se enviaron demasiados códigos a este número. Espere 10 minutos antes de pedir otro.",
  config: "El servicio de códigos no está configurado. Avísenos por WhatsApp 983 148 798.",
  servicio: "No se pudo comunicar con el servicio de SMS. Intente nuevamente en unos minutos.",
};
const falloVerify = (motivo: Exclude<ResultadoVerify, { ok: true }>["motivo"]): ResultadoVerify => ({ ok: false, motivo, mensaje: MENSAJES_VERIFY[motivo] });

/** Códigos de error de Twilio → motivo. https://www.twilio.com/docs/api/errors */
function motivoTwilio(status: number, code: number): Exclude<ResultadoVerify, { ok: true }>["motivo"] {
  if ([60200, 21211, 21614, 60205, 21408, 21612].includes(code)) return "numero_invalido";
  if (code === 60202) return "intentos_excedidos";
  if (code === 60203) return "envios_excedidos";
  if (code === 20404 || status === 404) return "expirado"; // la verificación ya venció, se aprobó o no existe
  if (status === 401 || code === 20003) return "config";
  return "servicio";
}

async function llamarVerify(ruta: "Verifications" | "VerificationCheck", datos: Record<string, string>): Promise<{ status: number; body: Record<string, unknown> }> {
  const sid = process.env.TWILIO_ACCOUNT_SID ?? "";
  const token = process.env.TWILIO_AUTH_TOKEN ?? "";
  const servicio = process.env.TWILIO_VERIFY_SERVICE_SID ?? "";
  const r = await fetch(`https://verify.twilio.com/v2/Services/${encodeURIComponent(servicio)}/${ruta}`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(datos),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: r.status, body };
}

/** verifications.create({ to, channel: 'sms' }). `celular` se normaliza a E.164 antes de enviarlo. */
export async function verifyEnviar(celular: string): Promise<ResultadoVerify> {
  const to = e164Peru(celular);
  if (!to) return falloVerify("numero_invalido");
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) return falloVerify("config");
  try {
    const { status, body } = await llamarVerify("Verifications", { To: to, Channel: "sms", Locale: "es" });
    if (status >= 200 && status < 300) return { ok: true, aprobado: false };
    console.error("Twilio Verify (envío)", status, body.code, String(body.message ?? "").slice(0, 200));
    return falloVerify(motivoTwilio(status, Number(body.code)));
  } catch (e) {
    console.error("Twilio Verify (envío)", e);
    return falloVerify("servicio");
  }
}

/** verificationChecks.create({ to, code }). aprobado=true solo si Twilio responde status 'approved'. */
export async function verifyComprobar(celular: string, codigo: string): Promise<ResultadoVerify> {
  const to = e164Peru(celular);
  if (!to) return falloVerify("numero_invalido");
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) return falloVerify("config");
  try {
    const { status, body } = await llamarVerify("VerificationCheck", { To: to, Code: codigo });
    if (status >= 200 && status < 300) return { ok: true, aprobado: body.status === "approved" };
    console.error("Twilio Verify (código)", status, body.code, String(body.message ?? "").slice(0, 200));
    return falloVerify(motivoTwilio(status, Number(body.code)));
  } catch (e) {
    console.error("Twilio Verify (código)", e);
    return falloVerify("servicio");
  }
}

/** Texto sin tildes para que el SMS ocupe un solo segmento (GSM-7). */
export const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E]/g, "");

// ---------------------------------------------------------------------
// Usuario del equipo (sesión Supabase del ERP)
// ---------------------------------------------------------------------
export interface UsuarioEquipo {
  id: string;
  usuario: string;
  nombre: string;
  soloLectura: boolean;
}
export async function usuarioEquipo(): Promise<UsuarioEquipo | null> {
  const sb = createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return null;
  const { data: p } = await sb.from("perfiles").select("usuario, nombre, rol, solo_lectura").eq("id", user.id).maybeSingle();
  return { id: user.id, usuario: p?.usuario ?? user.email ?? user.id, nombre: p?.nombre ?? p?.usuario ?? "Equipo", soloLectura: !!p?.solo_lectura || p?.rol === "gerencia" };
}
/** Para escribir: exige sesión y que no sea solo lectura. */
export async function exigirEditor(): Promise<UsuarioEquipo> {
  const u = await usuarioEquipo();
  if (!u) throw new Error("Sesión vencida: vuelva a iniciar sesión.");
  if (u.soloLectura) throw new Error("Su perfil es de solo lectura.");
  return u;
}

/** TIVE-2026-00001 / PLACA-2026-00002 (correlativo único de la base). */
export async function siguienteCodigo(tipo: "TIVE" | "PLACA"): Promise<string> {
  const [r] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('"tramite_codigo_seq"') AS n`;
  return `${tipo}-${new Date().getFullYear()}-${String(r.n).padStart(5, "0")}`;
}
