// =====================================================================
// API del PORTAL DE CLIENTES (la consume solo la web comboyvid.com/clientes, servidor a servidor).
//   POST /erp/api/portal/codigo     { dni, ip }               → envía el código SMS por Twilio Verify → { ok, reenviarEn: 60 }
//   POST /erp/api/portal/verificar  { dni, codigo, ip }       → { token, nombre }
//   POST /erp/api/portal/tramites   { token, ip }             → trámites del cliente de ese token
//   POST /erp/api/portal/descargar  { token, documentoId, confirmar, ip } → PDF
//   POST /erp/api/portal/salir      { token }
// Exige `Authorization: Bearer PORTAL_API_KEY`. Pública en middleware.ts (no usa la sesión del ERP).
// Todo filtra por el cliente del token: con un token no se ve nada de otro DNI.
// =====================================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/erp-comercial/prisma";
import {
  auditar, claveLimite, claveWebValida, e164Peru, enviarSms, hmac, igualSeguro, limiteExcedido, limiteSumar, nuevoCodigo, nuevoToken, sha256,
  verifyActivo, verifyComprobar, verifyEnviar,
} from "@/lib/erp-comercial/portal";
import { celularMascara, dniMascara, dniValido, estadoDesc, estadoLabel, normalizarPlaca, progreso, tituloTipo, TIPOS_TRAMITE, TIPOS_DOCUMENTO, CATEGORIAS, esTipo } from "@/lib/erp-comercial/tramites";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VIGENCIA_CODIGO_MS = 5 * 60_000;
const INACTIVIDAD_MS = 15 * 60_000;
const SESION_MAX_MS = 2 * 3600_000;

const json = (datos: unknown, status = 200) =>
  NextResponse.json(datos, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
const error = (mensaje: string, status = 400, extra: Record<string, unknown> = {}) => json({ ok: false, error: mensaje, ...extra }, status);
const texto = (v: unknown, max = 100) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Código de acceso: reenvío cada 60 s; máximo 5 envíos y 5 intentos por DNI en 10 minutos
const REENVIO_S = 60;
const VENTANA_S = 600;
const MAX_ENVIOS = 5;
const MAX_INTENTOS = 5;

const usosRecientes = (clave: string) =>
  prisma.portalLimite.count({ where: { clave, createdAt: { gt: new Date(Date.now() - VENTANA_S * 1000) } } });

/** Segundos que faltan para poder pedir otro código (0 si ya puede). */
async function segundosParaReenviar(clave: string): Promise<number> {
  const u = await prisma.portalLimite.findFirst({ where: { clave }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (!u) return 0;
  return Math.max(0, Math.ceil(REENVIO_S - (Date.now() - u.createdAt.getTime()) / 1000));
}

/** Login aprobado: crea la sesión del portal (el token solo se guarda como hash). */
async function abrirSesion(cli: { id: string; razonSocial: string | null; contacto: string | null }, ip: string) {
  const token = nuevoToken();
  await prisma.portalSesion.create({ data: { tokenHash: hmac(`t|${token}`), clienteId: cli.id, expira: new Date(Date.now() + SESION_MAX_MS), ip } });
  await prisma.portalSesion.deleteMany({ where: { expira: { lt: new Date() } } });
  await auditar(`cliente:${cli.id}`, "ingreso", "", ip);
  return { ok: true, token, nombre: cli.razonSocial || cli.contacto };
}

async function sesionDeToken(token: string) {
  if (!token || token.length > 100) return null;
  const s = await prisma.portalSesion.findUnique({ where: { tokenHash: hmac(`t|${token}`) } });
  if (!s) return null;
  const ahora = Date.now();
  if (s.expira.getTime() < ahora || ahora - s.ultimoUso.getTime() > INACTIVIDAD_MS) {
    await prisma.portalSesion.delete({ where: { id: s.id } }).catch(() => null);
    return null;
  }
  const cliente = await prisma.cliente.findUnique({ where: { id: s.clienteId }, select: { id: true, razonSocial: true, contacto: true } });
  if (!cliente) return null;
  await prisma.portalSesion.update({ where: { id: s.id }, data: { ultimoUso: new Date() } });
  return { sesion: s, cliente };
}

export async function POST(req: Request, { params }: { params: { accion: string } }) {
  if (!claveWebValida(req)) return error("No autorizado", 401);
  let b: Record<string, unknown>;
  try {
    b = (await req.json()) as Record<string, unknown>;
  } catch {
    return error("JSON inválido");
  }
  const ip = texto(b.ip, 64);

  try {
    switch (params.accion) {
      // -----------------------------------------------------------------
      case "codigo": {
        const dni = texto(b.dni, 20).replace(/\D/g, "");
        if (!dniValido(dni)) return error("Ingrese un DNI válido de 8 dígitos.");
        const kIp = claveLimite("ip-sms", ip || "sin-ip");
        const kDni = claveLimite("dni-sms", dni);
        if (await limiteExcedido(kIp, 10, 3600)) {
          await auditar("anonimo", "limite_ip_sms", "", ip);
          return error("Demasiadas solicitudes desde su conexión. Intente en 1 hora.", 429);
        }
        // Reenvío: 1 código cada 60 s y máximo 5 en 10 minutos por DNI
        const espere = await segundosParaReenviar(kDni);
        if (espere > 0) return error(`Espere ${espere} segundos para pedir otro código.`, 429, { reenviarEn: espere });
        if (await limiteExcedido(kDni, MAX_ENVIOS, VENTANA_S))
          return error("Superó el máximo de 5 códigos en 10 minutos. Espere unos minutos e intente de nuevo.", 429, { reenviarEn: VENTANA_S });
        // Tope general diario: protege el saldo de SMS ante un ataque distribuido
        if (await limiteExcedido("global-sms", Number(process.env.PORTAL_MAX_SMS_DIA ?? 300), 86400)) {
          await auditar("sistema", "ALERTA_tope_sms_diario", "", ip);
          return error("El servicio de códigos está saturado. Intente más tarde o escríbanos por WhatsApp.", 429);
        }
        await limiteSumar(kIp);
        await limiteSumar(kDni);
        const cli = await prisma.cliente.findFirst({ where: { documento: dni, tipoDocumento: "DNI" }, select: { id: true, telefono: true } });
        const cel = e164Peru(cli?.telefono);
        if (cli && cel) {
          await limiteSumar("global-sms");
          if (verifyActivo()) {
            // Twilio Verify genera y guarda el código: aquí no se guarda nada
            const r = await verifyEnviar(cel);
            await auditar(`cliente:${cli.id}`, r.ok ? "sms_enviado" : `sms_fallo_${r.motivo}`, `Cel ${celularMascara(cel)}`, ip);
            if (!r.ok) return error(r.mensaje, r.motivo === "envios_excedidos" ? 429 : r.motivo === "numero_invalido" ? 400 : 502, { motivo: r.motivo });
          } else {
            // Modo prueba (sin Twilio Verify): código propio, solo para pruebas internas
            const codigo = nuevoCodigo();
            await prisma.portalCodigo.updateMany({ where: { clienteId: cli.id, usado: false }, data: { usado: true } });
            await prisma.portalCodigo.create({ data: { clienteId: cli.id, hash: hmac(`c|${cli.id}|${codigo}`), expira: new Date(Date.now() + VIGENCIA_CODIGO_MS), ip } });
            const ok = await enviarSms(cel.slice(1), `COMBOY VID: su codigo de acceso es ${codigo}. Vence en 5 minutos. No lo comparta con nadie.`, `cliente:${cli.id}`);
            await auditar(`cliente:${cli.id}`, ok ? "sms_enviado" : "sms_fallo", `Cel ${celularMascara(cel)}`, ip);
          }
        } else {
          await espera(400 + Math.random() * 500); // mismo tiempo de respuesta: no revela si el DNI es cliente
          await auditar("anonimo", cli ? "dni_sin_celular" : "dni_no_registrado", dniMascara(dni), ip);
        }
        return json({ ok: true, reenviarEn: REENVIO_S });
      }

      // -----------------------------------------------------------------
      case "verificar": {
        const dni = texto(b.dni, 20).replace(/\D/g, "");
        const codigo = texto(b.codigo, 10).replace(/\D/g, "");
        const kIp = claveLimite("ip-otp", ip || "sin-ip");
        const kDni = claveLimite("dni-otp", dni);
        if (await limiteExcedido(kIp, 20, 3600)) return error("Demasiados intentos desde su conexión. Intente en 1 hora.", 429);
        if (!dniValido(dni) || !/^\d{6}$/.test(codigo)) return error("El código tiene 6 dígitos.");
        if (await limiteExcedido(kDni, MAX_INTENTOS, VENTANA_S))
          return error("Superó el máximo de 5 intentos en 10 minutos. Espere unos minutos y solicite un código nuevo.", 429, { nuevo: true });
        await limiteSumar(kIp);
        await limiteSumar(kDni);
        const cli = await prisma.cliente.findFirst({ where: { documento: dni, tipoDocumento: "DNI" }, select: { id: true, razonSocial: true, contacto: true, telefono: true } });

        if (verifyActivo()) {
          const cel = e164Peru(cli?.telefono);
          if (!cli || !cel) return error("El código expiró o ya fue usado. Solicite un código nuevo.", 401, { nuevo: true });
          const r = await verifyComprobar(cel, codigo);
          if (!r.ok) {
            await auditar(`cliente:${cli.id}`, `codigo_${r.motivo}`, "", ip);
            return error(r.mensaje, r.motivo === "servicio" || r.motivo === "config" ? 502 : 401, { nuevo: r.motivo === "expirado" || r.motivo === "intentos_excedidos", motivo: r.motivo });
          }
          if (!r.aprobado) {
            const restantes = Math.max(0, MAX_INTENTOS - (await usosRecientes(kDni)));
            await auditar(`cliente:${cli.id}`, "codigo_incorrecto", `quedan ${restantes}`, ip);
            if (restantes <= 0) return error("Superó el máximo de 5 intentos en 10 minutos. Espere unos minutos y solicite un código nuevo.", 429, { nuevo: true });
            return error(`Código incorrecto. Le quedan ${restantes} intento(s).`, 401, { restantes });
          }
          return json(await abrirSesion(cli, ip));
        }

        // Modo prueba (sin Twilio Verify)
        const otp = cli ? await prisma.portalCodigo.findFirst({ where: { clienteId: cli.id, usado: false }, orderBy: { createdAt: "desc" } }) : null;
        if (!cli || !otp || otp.expira.getTime() < Date.now() || otp.intentos >= 3)
          return error("El código expiró o se agotaron los intentos. Solicite un código nuevo.", 401, { nuevo: true });
        if (!igualSeguro(otp.hash, hmac(`c|${cli.id}|${codigo}`))) {
          const intentos = otp.intentos + 1;
          await prisma.portalCodigo.update({ where: { id: otp.id }, data: { intentos, usado: intentos >= 3 } });
          await auditar(`cliente:${cli.id}`, "codigo_incorrecto", `intento ${intentos}`, ip);
          if (intentos >= 3) return error("Se agotaron los intentos. Solicite un código nuevo.", 401, { nuevo: true });
          return error(`Código incorrecto. Le quedan ${3 - intentos} intento(s).`, 401, { restantes: 3 - intentos });
        }
        await prisma.portalCodigo.update({ where: { id: otp.id }, data: { usado: true } });
        return json(await abrirSesion(cli, ip));
      }

      // -----------------------------------------------------------------
      case "tramites": {
        const s = await sesionDeToken(texto(b.token));
        if (!s) return error("Sesión vencida. Ingrese nuevamente.", 401, { salir: true });
        const tramites = await prisma.tramite.findMany({
          where: { clienteId: s.cliente.id, archivado: false },
          orderBy: { updatedAt: "desc" },
          include: {
            historial: { orderBy: { fecha: "desc" } },
            documentos: { where: { vigente: true }, orderBy: { createdAt: "desc" }, select: { id: true, tipo: true, nombre: true, bytes: true, version: true, createdAt: true } },
          },
        });
        return json({
          ok: true,
          nombre: s.cliente.razonSocial || s.cliente.contacto,
          tramites: tramites.map((t) => ({
            codigo: t.codigo,
            tipo: t.tipo,
            titulo: tituloTipo(t.tipo),
            tipoNombre: esTipo(t.tipo) ? TIPOS_TRAMITE[t.tipo].nombre : t.tipo,
            estado: t.estado,
            estadoLabel: estadoLabel(t.tipo, t.estado),
            estadoDesc: estadoDesc(t.tipo, t.estado),
            progreso: progreso(t.tipo, t.estado),
            categoria: CATEGORIAS[t.categoria] ?? "",
            concesionario: t.concesionario,
            vehiculo: t.vehiculo,
            placa: t.placa,
            serieFinal: t.serie ? t.serie.slice(-4) : "",
            nota: t.nota,
            creado: t.createdAt,
            actualizado: t.updatedAt,
            // Qué dato pide la descarga: la placa, o los 4 últimos del VIN si todavía no hay placa
            confirmar: t.placa ? "placa" : t.serie ? "serie" : "",
            historial: t.historial.map((h) => ({ estado: estadoLabel(t.tipo, h.estado), nota: h.nota, fecha: h.fecha })),
            documentos: t.documentos.map((d) => ({ id: d.id, tipo: TIPOS_DOCUMENTO[d.tipo] ?? d.tipo, nombre: d.nombre, bytes: d.bytes, version: d.version, fecha: d.createdAt })),
          })),
        });
      }

      // -----------------------------------------------------------------
      case "descargar": {
        const s = await sesionDeToken(texto(b.token));
        if (!s) return error("Sesión vencida. Ingrese nuevamente.", 401, { salir: true });
        const actor = `cliente:${s.cliente.id}`;
        const id = texto(b.documentoId, 40);
        const d = await prisma.tramiteDocumento.findFirst({
          where: { id, vigente: true, tramite: { clienteId: s.cliente.id, archivado: false } },
          include: { tramite: { select: { codigo: true, placa: true, serie: true } } },
        });
        if (!d) {
          await auditar(actor, "descarga_denegada", `doc ${id}`, ip);
          return error("Documento no disponible.", 404);
        }
        const dato = normalizarPlaca(texto(b.confirmar, 20));
        const esperado = d.tramite.placa ? normalizarPlaca(d.tramite.placa) : d.tramite.serie ? normalizarPlaca(d.tramite.serie).slice(-4) : "";
        if (esperado && !igualSeguro(dato, esperado)) {
          const fallos = s.sesion.fallos + 1;
          await auditar(actor, "confirmacion_incorrecta", `${d.tramite.codigo} intento ${fallos}`, ip);
          if (fallos >= 5) {
            await prisma.portalSesion.delete({ where: { id: s.sesion.id } });
            await auditar(actor, "ALERTA_sesion_cerrada", "5 intentos de descarga fallidos", ip);
            return error("Demasiados intentos. Por seguridad cerramos su sesión.", 401, { salir: true });
          }
          await prisma.portalSesion.update({ where: { id: s.sesion.id }, data: { fallos } });
          return error(d.tramite.placa ? "La placa no coincide con la registrada." : "Los caracteres del N.° de serie no coinciden.", 403);
        }
        const contenido = Buffer.from(d.contenido);
        if (!igualSeguro(sha256(contenido), d.sha256)) {
          await auditar("sistema", "ALERTA_integridad", `doc ${d.id} alterado`, ip);
          return error("El documento no está disponible en este momento. Avísenos por WhatsApp 983 148 798.", 500);
        }
        await prisma.portalSesion.update({ where: { id: s.sesion.id }, data: { fallos: 0 } });
        await auditar(actor, "descarga", `${d.tramite.codigo} ${d.tipo} v${d.version}`, ip);
        const nombre = `${(d.tramite.placa || d.tramite.codigo).replace(/[^A-Za-z0-9-]/g, "")}-${d.tipo}.pdf`;
        return new Response(contenido, {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="${nombre}"`,
            "Content-Length": String(contenido.length),
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }

      // -----------------------------------------------------------------
      case "salir": {
        const token = texto(b.token);
        if (token) {
          const s = await prisma.portalSesion.findUnique({ where: { tokenHash: hmac(`t|${token}`) } });
          if (s) {
            await prisma.portalSesion.delete({ where: { id: s.id } });
            await auditar(`cliente:${s.clienteId}`, "salida", "", ip);
          }
        }
        return json({ ok: true });
      }
    }
    return error("Acción no válida", 404);
  } catch (e) {
    console.error("portal", params.accion, e);
    return error("Error interno. Intente nuevamente en unos minutos.", 500);
  }
}
