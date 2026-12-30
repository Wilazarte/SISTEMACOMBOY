"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, KeyRound, Loader2, Lock, LogIn, Mail, MonitorX, Route, ShieldCheck } from "lucide-react";
import { CLAVE_MODULO, CLAVE_USUARIO, RUTA_SUCURSAL, inicioDe, login, logout, perteneceAModulo, puedeVer, soloSecocha, useSesion, type ModuloLogin, type Sesion } from "@/lib/auth";
import { homeAsignado } from "@/lib/permisosPlanta";
import { olvidarSedes } from "@/lib/sedes";
import { validarEntradaSecocha } from "@/lib/loginSecocha";
import { guardarCredencial, leerCredencial, moduloRecordado, olvidarCredencial, recordarDisponible } from "@/lib/recordarCredenciales";
import { getSucursalActual } from "@/lib/sucursalActual";

/**
 * Inicio de sesión (Williams, 2026-12-07): ya no se elige módulo. Cada persona entra con su CORREO y su
 * contraseña personal (Soporte › Usuarios y accesos) y el sistema la lleva a su módulo principal; los módulos
 * adicionales quedan en su barra de accesos. /secocha/login (inicial = "sucursal") valida además la sede.
 * Se mantiene el diseño de dos paneles. "Recordar" guarda la contraseña cifrada en el equipo (lib/recordarCredenciales.ts).
 */

/** Clave de "recordar" del login único (antes había una por módulo). */
const CLAVE_RECORDAR = "erp";

const CAMPO =
  "h-12 w-full focus-visible:outline-none rounded-xl border border-white/15 bg-white/[0.07] pl-11 text-[15px] text-white outline-none transition placeholder:text-white/35 focus:border-[#00f2fe] focus:bg-white/[0.1] focus:ring-2 focus:ring-[#00f2fe]/25";

/** A dónde entra cada persona: su módulo principal (los adicionales se abren desde su INICIO). */
function destinoDe(s: Sesion, siguiente: string | null): string {
  const asignado = homeAsignado(s);
  const destino = asignado ?? inicioDe(s);
  // Enlace que pedía una página concreta (sesión vencida): se respeta si la puede ver
  if (siguiente && siguiente.startsWith("/") && puedeVer(s, siguiente.split("?")[0])) return siguiente;
  return destino;
}

export default function LoginDosPaneles({ inicial = "", siguiente = null }: { inicial?: ModuloLogin | ""; siguiente?: string | null }) {
  const router = useRouter();
  const { sesion } = useSesion();
  const esSecocha = inicial === "sucursal";
  const claveRecordar = esSecocha ? "sucursal" : CLAVE_RECORDAR;
  const [correo, setCorreo] = useState("");
  const [pass, setPass] = useState("");
  const [ver, setVer] = useState(false);
  const [error, setError] = useState("");
  // Aviso al volver al login después de que la sesión se cerró en otro dispositivo
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("aviso") === "sesion-cerrada")
      setError("Su sesión se cerró: la cuenta se abrió en otro dispositivo o se cerró en todos los dispositivos.");
  }, []);
  const [enviando, setEnviando] = useState(false);
  // Modo "cerrar sesión en otros dispositivos": pide de nuevo correo y contraseña (Williams, 2026-12-30)
  const [cerrando, setCerrando] = useState(false);
  const previo = useRef({ correo: "", pass: "" });
  const [puedeRecordar, setPuedeRecordar] = useState(false);
  const [recordar, setRecordar] = useState(false);
  const correoRef = useRef<HTMLInputElement>(null);

  // Correo y contraseña guardados en este equipo (también los del login anterior por módulo)
  useEffect(() => {
    let vigente = true;
    recordarDisponible().then(async (ok) => {
      if (!vigente) return;
      setPuedeRecordar(ok);
      if (!ok) return correoRef.current?.focus();
      const c = (await leerCredencial(claveRecordar)) ?? (!esSecocha && moduloRecordado() ? await leerCredencial(moduloRecordado()) : null);
      if (!vigente) return;
      if (c) {
        setCorreo(c.usuario);
        setPass(c.pass);
        setRecordar(true);
      } else correoRef.current?.focus();
    });
    return () => {
      vigente = false;
    };
  }, [claveRecordar, esSecocha]);

  // Sesión ya abierta: directo a su módulo
  useEffect(() => {
    if (!sesion || enviando) return;
    if (esSecocha) {
      if (perteneceAModulo(sesion, "sucursal")) router.replace(soloSecocha(sesion) ? RUTA_SUCURSAL : inicioDe(sesion));
      return;
    }
    router.replace(soloSecocha(sesion) ? RUTA_SUCURSAL : destinoDe(sesion, null));
  }, [sesion, router, enviando, esSecocha]);

  const negar = async (msg: string) => {
    await logout();
    setEnviando(false);
    setPass("");
    setError(msg);
  };

  const abrirCierre = () => {
    previo.current = { correo, pass };
    setCorreo("");
    setPass("");
    setVer(false);
    setError("");
    setCerrando(true);
    correoRef.current?.focus();
  };

  const volver = () => {
    setCorreo(previo.current.correo);
    setPass(previo.current.pass);
    setError("");
    setCerrando(false);
  };

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!correo.trim() || !pass) {
      setError("Ingrese su correo y su contraseña.");
      return;
    }
    setEnviando(true);
    // Supabase Auth + tabla perfiles (módulo principal y adicionales), ver lib/auth.ts
    const r = await login(correo, pass, cerrando);
    if (!r.sesion) {
      setEnviando(false);
      setPass("");
      setError(r.error ?? "Correo o contraseña incorrectos.");
      // La contraseña guardada ya no sirve (la cambiaron): se olvida
      if (recordar && !cerrando && !r.otroDispositivo) olvidarCredencial(claveRecordar);
      return;
    }
    const s = r.sesion;
    const recordarAhora = async () => {
      if (!puedeRecordar) return;
      if (recordar) await guardarCredencial(claveRecordar, correo.trim(), pass);
      else await olvidarCredencial(claveRecordar);
    };

    // Personal de Secocha (o entrada por /secocha/login): se valida su sede
    if (esSecocha || soloSecocha(s) || s.rol === "sucursal") {
      const v = await validarEntradaSecocha(s);
      if (!v.destino) {
        olvidarSedes();
        return negar(v.error ?? "Este usuario no tiene acceso a esta sucursal.");
      }
      await recordarAhora();
      router.replace(v.destino);
      return;
    }
    try {
      // El encabezado muestra el módulo con el que entró: SOPORTE o su módulo principal
      if (s.rol === "creador") window.localStorage.setItem(CLAVE_MODULO, "soporte");
      else window.localStorage.removeItem(CLAVE_MODULO);
      window.localStorage.setItem(CLAVE_USUARIO, s.usuario);
    } catch {
      /* almacenamiento bloqueado */
    }
    await recordarAhora();
    router.replace(destinoDe(s, siguiente));
  };

  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-[#EEF0F4]">
      {/* Fondo: imagen del login + malla GLASS */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-[-1]">
        <Image src="/assets/fondo-navidad-logo.png" alt="" fill priority quality={90} sizes="100vw" className="object-cover object-center" />
      </div>

      <main className="flex min-h-screen items-center justify-center px-4 py-4 md:py-6">
        <div className="grid w-full max-w-[1040px] overflow-hidden rounded-[28px] border border-white/15 shadow-[0_30px_80px_rgba(0,0,0,0.6)] md:grid-cols-[1fr_1.08fr]">
          {/* ===== Panel izquierdo: marca y cómo se entra ===== */}
          <section className="relative overflow-hidden bg-[#f6f8fc] px-5 pb-14 pt-6 text-[#0f1b33] sm:px-8 md:flex md:flex-col md:justify-center md:px-10 md:pb-24 md:pt-7">
            <OndasClaras />
            <div className="relative">
              <div className="flex justify-center">
                <Image src="/logo-login.png" alt="COMBOY VID" width={900} height={334} priority className="h-16 w-auto max-w-full object-contain md:h-[84px]" />
              </div>
              <h1 className="mt-3 text-center text-[26px] font-extrabold leading-tight tracking-tight md:text-[30px]">Iniciar sesión</h1>
              <p className="mt-1 text-center text-sm text-[#4b5b78]">{esSecocha ? "Sucursal" : "Con su correo y contraseña personal"}</p>

              <ul className="mt-6 hidden space-y-2.5 md:block">
                <Paso icon={ShieldCheck} titulo="Una cuenta por persona" texto="Soporte crea su usuario con su correo y le asigna su módulo." />
                <Paso icon={Route} titulo="Entra directo a su módulo" texto="El sistema lo lleva a su módulo principal; los adicionales están en su INICIO." />
                <Paso icon={KeyRound} titulo="¿Primera vez u olvidó su contraseña?" texto="Pida a Soporte un enlace para crear una nueva." />
              </ul>
            </div>
          </section>

          {/* ===== Panel derecho: correo y contraseña ===== */}
          <section className="relative overflow-hidden bg-[#0d1424] px-5 py-8 sm:px-8 md:px-12 md:py-12">
            <OndasOscuras />
            <form onSubmit={entrar} noValidate className="relative mx-auto flex h-full w-full max-w-[400px] flex-col justify-center">
              <p className="text-center text-[11px] font-bold uppercase tracking-[0.18em] text-[#00f2fe]">ERP COMBOY VID</p>
              <h2 className="mt-1 text-center text-2xl font-bold text-white">{cerrando ? "Cerrar otros dispositivos" : "Bienvenido"}</h2>
              <p className="mt-1 text-center text-sm text-white/55">{cerrando ? "Escriba su correo y su contraseña para confirmar que la cuenta es suya." : "Ingrese su correo y su contraseña."}</p>

              <div className="mt-7 space-y-4">
                <label className="block">
                  <span className="mb-1.5 block text-center text-xs font-semibold uppercase tracking-wide text-white/55">Correo</span>
                  <span className="relative block">
                    <Mail size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#00f2fe]" />
                    <input
                      ref={correoRef}
                      type="email"
                      inputMode="email"
                      value={correo}
                      onChange={(e) => setCorreo(e.target.value)}
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder={esSecocha ? "sucsecocha@comboyvid.com" : "nombre@comboyvid.com"}
                      className={`${CAMPO} pr-3`}
                    />
                  </span>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-center text-xs font-semibold uppercase tracking-wide text-white/55">Contraseña</span>
                  <span className="relative block">
                    <Lock size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#00f2fe]" />
                    <input
                      type={ver ? "text" : "password"}
                      value={pass}
                      onChange={(e) => setPass(e.target.value)}
                      autoComplete="current-password"
                      placeholder="••••••••"
                      className={`${CAMPO} pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setVer((v) => !v)}
                      className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-white/50 transition hover:bg-white/10 hover:text-white"
                      aria-label={ver ? "Ocultar contraseña" : "Mostrar contraseña"}
                    >
                      {ver ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </span>
                </label>

                {/* Web, PC, Tauri y APK (oculto si el equipo no permite cifrar, p. ej. sin HTTPS) */}
                {puedeRecordar && !cerrando && (
                  <label className="flex cursor-pointer select-none items-center gap-2.5 text-sm text-white/80">
                    <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} className="h-4 w-4 accent-[#00c8ff] focus-visible:outline-[#00f2fe]" />
                    Recordar correo y contraseña en este equipo
                  </label>
                )}
              </div>

              {error && (
                <p role="alert" className="mt-4 flex animate-aparecer items-center gap-2 rounded-xl border border-[#ff2a5f]/40 bg-[#ff2a5f]/10 px-3 py-2.5 text-sm font-medium text-[#ffb4c4]">
                  <AlertCircle size={16} className="shrink-0" /> {error}
                </p>
              )}

              <button
                type="submit"
                disabled={enviando}
                className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#c41e3a] via-[#0066ff] to-[#00d4fe] text-[15px] font-bold tracking-wide text-white shadow-[0_8px_24px_rgba(0,102,255,0.35)] transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {enviando ? <Loader2 size={18} className="animate-spin" /> : cerrando ? <MonitorX size={18} /> : <LogIn size={18} />}{" "}
                {cerrando ? "Cerrar los otros y entrar aquí" : "Ingresar"}
              </button>
              <button
                type="button"
                onClick={cerrando ? volver : abrirCierre}
                disabled={enviando}
                className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/5 px-3 py-2 text-sm font-semibold text-white/85 transition hover:bg-white/15 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
              >
                {cerrando ? (
                  "Volver"
                ) : (
                  <>
                    <MonitorX size={17} className="shrink-0" /> Cerrar sesión en otros dispositivos
                  </>
                )}
              </button>
              <p className="mt-4 text-center text-xs text-white/50 md:hidden">¿Primera vez u olvidó su contraseña? Pida a Soporte un enlace.</p>
              <p className="mt-5 text-center text-[11px] text-white/35">COMBOY VID · Soluciones mineras, innovación que impulsa la minería</p>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}

function Paso({ icon: Icon, titulo, texto }: { icon: typeof ShieldCheck; titulo: string; texto: string }) {
  return (
    <li className="flex gap-3 rounded-xl border border-[#e1e7f2] bg-white/80 px-3 py-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#c41e3a]/10 text-[#c41e3a]">
        <Icon size={16} strokeWidth={2.2} />
      </span>
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold">{titulo}</span>
        <span className="block text-[12.5px] leading-snug text-[#4b5b78]">{texto}</span>
      </span>
    </li>
  );
}

/** Ondas al pie del panel claro (adaptación de la referencia, en azul eléctrico y cian). */
function OndasClaras() {
  return (
    <svg aria-hidden viewBox="0 0 400 140" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-12 w-full md:h-28">
      <path d="M0,70 C90,20 170,120 260,70 C320,38 360,50 400,30 L400,140 L0,140 Z" fill="#00c8fe" opacity="0.18" />
      <path d="M0,95 C80,60 180,140 280,92 C330,70 370,78 400,62 L400,140 L0,140 Z" fill="#0066ff" opacity="0.22" />
      <path d="M0,120 C100,92 190,140 300,112 C350,100 380,104 400,96 L400,140 L0,140 Z" fill="#0f1b33" opacity="0.9" />
    </svg>
  );
}

/** Ondas del panel oscuro: azul eléctrico, cian y un trazo rojo fuego de la marca. */
function OndasOscuras() {
  return (
    <svg aria-hidden viewBox="0 0 500 600" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
      <defs>
        <linearGradient id="ola-azul" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0066ff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#00f2fe" stopOpacity="0.15" />
        </linearGradient>
        <linearGradient id="ola-fuego" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ff2a5f" stopOpacity="0" />
          <stop offset="1" stopColor="#ff2a5f" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <path d="M0,0 L500,0 L500,120 C380,190 260,40 120,110 C70,135 30,120 0,100 Z" fill="url(#ola-azul)" />
      <path d="M0,40 C120,140 260,10 500,150" fill="none" stroke="#00f2fe" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M0,600 L500,600 L500,470 C400,420 300,560 170,500 C100,470 40,490 0,520 Z" fill="url(#ola-azul)" opacity="0.6" />
      <path d="M0,560 C140,470 300,600 500,500" fill="none" stroke="url(#ola-fuego)" strokeWidth="3" />
    </svg>
  );
}
