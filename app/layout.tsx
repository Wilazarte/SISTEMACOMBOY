import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
// 5 temas de color + COMBOY VID (predeterminado): variables por data-tema (ver lib/temas.ts)
import "./themes.css";
import { TablasMovil } from "@/components/TablasMovil";
import { AppNativa } from "@/components/app-nativa/AppNativa";

export const metadata: Metadata = {
  title: "ERP COMBOY VID",
  description: "Sistema de compras, almacén y tesorería",
  // Sistema interno: fuera de Google y de cualquier buscador
  robots: { index: false, follow: false },
  // iPad y Mac: se instala desde Safari (Agregar a pantalla de inicio / Agregar al Dock) y abre sin barra del navegador
  manifest: "/manifest.webmanifest",
  applicationName: "ERP COMBOY VID",
  appleWebApp: { capable: true, title: "COMBOY VID", statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  formatDetection: { telephone: false },
};

// iPad en horizontal y vertical: la pantalla usa todo el ancho (sin barras del navegador al instalarla)
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b1530",
};

// Pinta el tema guardado (lib/preferencias.ts, clave erp_tema) antes de que cargue React: evita el destello claro→oscuro.
const SCRIPT_TEMA = `try{var t=localStorage.getItem("erp_tema")||"sistema";if(t==="oscuro"||(t==="sistema"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
      </head>
      <body>
        {children}
        {/* Celular: tablas como tarjetas, sin barra horizontal (app/globals.css) */}
        <TablasMovil />
        <AppNativa />
      </body>
    </html>
  );
}
