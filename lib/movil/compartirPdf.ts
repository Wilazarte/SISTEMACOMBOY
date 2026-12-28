"use client";

// =====================================================================
// PDF en la app Android (Capacitor). Dentro del WebView de Android no funcionan
// window.print() ni las descargas por enlace (<a download>), y navigator.share
// normalmente no existe. Por eso el PDF se guarda en la caché de la app y se
// entrega al menú Compartir del sistema: desde ahí se envía por WhatsApp con el
// archivo adjunto y se imprime con la app de PDF / impresora del celular.
// =====================================================================

import { Directory, Filesystem } from "@capacitor/filesystem";

const CARPETA = "compartir";

function aBase64(bytes: Uint8Array): string {
  let binario = "";
  const TROZO = 0x8000;
  for (let i = 0; i < bytes.length; i += TROZO) {
    binario += String.fromCharCode(...bytes.subarray(i, i + TROZO));
  }
  return btoa(binario);
}

/** Abre el menú Compartir de Android con el PDF adjunto. Devuelve false si el usuario lo cerró. */
export async function compartirPdfNativo(bytes: Uint8Array, nombreArchivo: string, opciones: { texto?: string; titulo: string }): Promise<boolean> {
  const { Share } = await import("@capacitor/share");
  const ruta = `${CARPETA}/${nombreArchivo}`;
  await Filesystem.writeFile({ path: ruta, data: aBase64(bytes), directory: Directory.Cache, recursive: true });
  const { uri } = await Filesystem.getUri({ path: ruta, directory: Directory.Cache });
  try {
    await Share.share({
      title: opciones.titulo,
      text: opciones.texto,
      files: [uri],
      dialogTitle: opciones.titulo,
    });
    return true;
  } catch (e) {
    // Cancelar el menú Compartir no es un error
    if (e instanceof Error && /cancel/i.test(e.message)) return false;
    throw e;
  }
}
