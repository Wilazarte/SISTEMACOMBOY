"use client";

// =====================================================================
// Crear contraseña desde el enlace de Soporte › Usuarios y accesos (Edge Function gestionar-acceso, acción
// "enlace"). Supabase redirige aquí con la sesión de recuperación en el hash (#access_token=…&type=recovery)
// o con ?code= (PKCE). La persona escribe su contraseña y queda guardada solo en Supabase Auth: el ERP no la lee
// ni la guarda en ningún otro lado. Ruta pública (empieza con /login).
// =====================================================================

import { useEffect, useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Estado = "cargando" | "listo" | "sin-enlace" | "guardado";

export default function CrearContrasenaPage() {
  const [estado, setEstado] = useState<Estado>("cargando");
  const [correo, setCorreo] = useState("");
  const [error, setError] = useState("");
  const [clave, setClave] = useState("");
  const [repetir, setRepetir] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const sb = createClient();
    (async () => {
      try {
        const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
        const query = new URLSearchParams(window.location.search);
        const falla = hash.get("error_description") || query.get("error_description");
        if (falla) throw new Error(falla.replace(/\+/g, " "));
        const access_token = hash.get("access_token");
        const refresh_token = hash.get("refresh_token");
        const code = query.get("code");
        if (access_token && refresh_token) {
          const { error: e } = await sb.auth.setSession({ access_token, refresh_token });
          if (e) throw e;
        } else if (code) {
          const { error: e } = await sb.auth.exchangeCodeForSession(code);
          if (e) throw e;
        }
        // El token no debe quedar en la barra de direcciones ni en el historial
        window.history.replaceState(null, "", window.location.pathname);
        const { data } = await sb.auth.getUser();
        if (!data.user) {
          // Sin token ni error de Supabase: el enlace llegó incompleto o ya se usó (correo o antivirus lo abrieron antes).
          setError(access_token || code ? "" : "El enlace llegó incompleto o ya se usó. Abra el último enlace del correo, en este mismo navegador.");
          setEstado("sin-enlace");
          return;
        }
        setCorreo(data.user.email ?? "");
        setEstado("listo");
      } catch (e) {
        window.history.replaceState(null, "", window.location.pathname);
        setError(traducir((e as Error).message));
        setEstado("sin-enlace");
      }
    })();
  }, []);

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError("");
    if (clave.length < 8) return setError("La contraseña debe tener al menos 8 caracteres.");
    if (!/[A-Za-z]/.test(clave) || !/\d/.test(clave)) return setError("Use letras y números.");
    if (clave !== repetir) return setError("Las dos contraseñas no coinciden.");
    setGuardando(true);
    const sb = createClient();
    const { error: e } = await sb.auth.updateUser({ password: clave });
    setGuardando(false);
    if (e) return setError(traducir(e.message));
    setClave("");
    setRepetir("");
    // Que entre por el login normal, con su correo y la contraseña nueva
    await sb.auth.signOut();
    setEstado("guardado");
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#CCD0CF] p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-lg">
        <div className="mb-4 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#11212D] text-white">
            <KeyRound size={18} />
          </span>
          <div>
            <h1 className="text-lg font-semibold text-[#06141B]">Crear contraseña</h1>
            <p className="text-xs text-[#4A5C6A]">ERP COMBOY VID</p>
          </div>
        </div>

        {estado === "cargando" && (
          <p className="flex items-center gap-2 text-sm text-[#4A5C6A]">
            <Loader2 size={16} className="animate-spin" /> Validando el enlace…
          </p>
        )}

        {estado === "sin-enlace" && (
          <div className="space-y-3 text-sm text-[#253745]">
            <p className="rounded-lg bg-[#F7CBCA] px-3 py-2 text-[#7A2E2C]">{error || "El enlace no es válido o ya venció."}</p>
            <p>Pida a Soporte un enlace nuevo desde Usuarios y accesos. Cada enlace sirve una sola vez.</p>
            <a href="/login" className="inline-block rounded-lg bg-[#5D6B6B] px-4 py-2 font-semibold text-white">Ir al inicio de sesión</a>
          </div>
        )}

        {estado === "listo" && (
          <form onSubmit={guardar} className="space-y-3">
            <p className="text-sm text-[#253745]">
              Cuenta: <b>{correo}</b>
            </p>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[#253745]">Contraseña nueva</span>
              <input type="password" autoComplete="new-password" value={clave} onChange={(e) => setClave(e.target.value)} className="w-full rounded-lg border border-[#9BA8AB] px-3 py-2 outline-none focus:border-[#253745]" required />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[#253745]">Repetir contraseña</span>
              <input type="password" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} className="w-full rounded-lg border border-[#9BA8AB] px-3 py-2 outline-none focus:border-[#253745]" required />
            </label>
            <p className="text-xs text-[#4A5C6A]">Mínimo 8 caracteres, con letras y números. Es personal: no la comparta.</p>
            {error && <p className="rounded-lg bg-[#F7CBCA] px-3 py-2 text-sm text-[#7A2E2C]">{error}</p>}
            <button type="submit" disabled={guardando} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#5D6B6B] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
              {guardando && <Loader2 size={15} className="animate-spin" />} Guardar contraseña
            </button>
          </form>
        )}

        {estado === "guardado" && (
          <div className="space-y-3 text-sm text-[#253745]">
            <p className="rounded-lg bg-[#BDD7D8] px-3 py-2">Contraseña creada. Ya puede entrar con su correo y su contraseña.</p>
            <a href="/login" className="inline-block rounded-lg bg-[#5D6B6B] px-4 py-2 font-semibold text-white">Ir al inicio de sesión</a>
          </div>
        )}
      </div>
    </main>
  );
}

function traducir(m: string): string {
  if (/expired|invalid|otp/i.test(m)) return "El enlace no es válido o ya venció. Cada enlace sirve una sola vez.";
  if (/same.*password|different from the old/i.test(m)) return "Use una contraseña distinta de la anterior.";
  if (/weak|short|at least/i.test(m)) return "La contraseña es muy débil: use al menos 8 caracteres con letras y números.";
  return m;
}
