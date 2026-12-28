"use client";

// =====================================================================
// Aviso de versión nueva de la app Android (Capacitor).
// Cada publicación de android/ (workflow android-apk.yml) crea un Release "apk-v1.0.N" que NO es
// "latest" (ese es de la app de Windows). Aquí se leen esos Releases y, si hay un N mayor que el
// build instalado, se ofrece descargar el APK. Android lo descarga en el navegador y el usuario
// lo instala encima (sin desinstalar). Solo corre dentro de la app Android.
// =====================================================================

import { esCapacitor } from "@/lib/offline/plataforma";

const REPO = "Wilazarte/SISTEMACOMBOY";
const PATRON_TAG = /^apk-v1\.0\.(\d+)$/;

export interface ActualizacionApk {
  /** Número de build del APK nuevo (1.0.N) */
  build: number;
  /** Enlace directo al APK */
  url: string;
}

/** Build instalado (versionCode = número del workflow). Null si no se puede leer. */
async function buildInstalado(): Promise<number | null> {
  try {
    const { App } = await import("@capacitor/app");
    const info = await App.getInfo();
    const n = Number(info.build);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

interface AssetGh {
  name: string;
  browser_download_url: string;
}
interface ReleaseGh {
  tag_name: string;
  draft: boolean;
  assets: AssetGh[];
}

/** Busca el APK más nuevo publicado. Devuelve null si no hay uno más nuevo o si no hay red. */
export async function buscarActualizacionApk(): Promise<ActualizacionApk | null> {
  if (!esCapacitor()) return null;
  // Sin el plugin de versión, la app instalada es anterior a este aviso: se trata como build 0
  // (ofrece la última versión publicada una vez).
  const actual = (await buildInstalado()) ?? 0;
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=30`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    const releases = (await res.json()) as ReleaseGh[];
    let mejor: ActualizacionApk | null = null;
    for (const r of releases) {
      const m = PATRON_TAG.exec(r.tag_name);
      if (!m || r.draft) continue;
      const build = Number(m[1]);
      if (build <= actual || (mejor && build <= mejor.build)) continue;
      // Si hay APK firmado de producción, se ofrece ese; si no, el debug
      const archivo = r.assets.find((a) => a.name === "COMBOY-ERP-firmado.apk") ?? r.assets.find((a) => a.name === "COMBOY-ERP.apk");
      if (archivo) mejor = { build, url: archivo.browser_download_url };
    }
    return mejor;
  } catch {
    return null;
  }
}
