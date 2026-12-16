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
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM (o TWILIO_MESSAGING_SERVICE_SID)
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
