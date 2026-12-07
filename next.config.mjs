// Web (Vercel): servidor Next normal, con middleware de login, headers de seguridad y redirects.
// App Tauri: `npm run build:tauri` compila con TAURI_EXPORT=1 → export estático en out/ (frontendDist de src-tauri).
// El export estático no admite middleware, headers ni redirects, por eso solo se activa para Tauri.
const exportTauri = process.env.TAURI_EXPORT === "1";

// pdf.js (vista previa de PDF, components/VisorPDF) trae un require opcional de "canvas" solo para Node: en el navegador no se usa.
const webpack = (config) => {
  config.resolve.alias = { ...config.resolve.alias, canvas: false };
  return config;
};

/** @type {import('next').NextConfig} */
const webConfig = {
  reactStrictMode: true,
  webpack,
  experimental: {
    // ERP Comercial: instrumentation.ts arranca el motor de automatizaciones (lib/erp-comercial/scheduler)
    instrumentationHook: true,
    serverComponentsExternalPackages: ["@prisma/client", "pdf-lib"],
  },
  // ERP Comercial (antes COMBOY-ERP, ahora en /erp/*): las direcciones que ya conoce Meta y las URLs guardadas
  // en la base siguen funcionando. Rewrite (no redirect) para que el webhook reciba el POST tal cual.
  async rewrites() {
    return [
      { source: "/api/whatsapp/webhook", destination: "/erp/api/whatsapp/webhook" },
      { source: "/api/whatsapp/media/:id", destination: "/erp/api/whatsapp/media/:id" },
      { source: "/api/equipos/:id/pdf", destination: "/erp/api/equipos/:id/pdf" },
      { source: "/privacidad", destination: "/erp/privacidad" },
    ];
  },
  // ERP privado: nunca se muestra embebido en otra web (siempre en su propia pestaña) y los buscadores no lo indexan.
  async headers() {
    return [
      {
        source: "/:ruta*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
  // El módulo Sucursal ahora es Secocha: las direcciones antiguas siguen funcionando
  async redirects() {
    return [
      // Dirección antigua de la Sucursal (la página app/sucursal-beta se quitó en la limpieza del 2026-12-07)
      { source: "/sucursal-beta", destination: "/secocha", permanent: false },
      { source: "/sucursal", destination: "/secocha", permanent: false },
      { source: "/sucursal/:ruta*", destination: "/secocha/:ruta*", permanent: false },
      // El Catálogo de Productos ahora es una pestaña de Ventas
      { source: "/dashboard/productos", destination: "/logistica/catalogo-productos", permanent: false },
      // Logística Planta: los accesos abren los módulos actuales tal cual (sin cambiar su diseño)
      { source: "/logistica/ventas", destination: "/ventas", permanent: false },
      // Catálogo, Solicitudes y Categorías de productos se trasladaron a Logística (Williams 2026-12-01)
      { source: "/dashboard/ventas", has: [{ type: "query", key: "tab", value: "productos" }, { type: "query", key: "sub", value: "solicitudes" }], destination: "/logistica/solicitudes-productos", permanent: false },
      { source: "/dashboard/ventas", has: [{ type: "query", key: "tab", value: "productos" }, { type: "query", key: "sub", value: "categorias" }], destination: "/logistica/categorias-productos", permanent: false },
      { source: "/dashboard/ventas", has: [{ type: "query", key: "tab", value: "productos" }], destination: "/logistica/catalogo-productos", permanent: false },
      { source: "/ventas", has: [{ type: "query", key: "tab", value: "productos" }, { type: "query", key: "sub", value: "solicitudes" }], destination: "/logistica/solicitudes-productos", permanent: false },
      { source: "/ventas", has: [{ type: "query", key: "tab", value: "productos" }, { type: "query", key: "sub", value: "categorias" }], destination: "/logistica/categorias-productos", permanent: false },
      { source: "/ventas", has: [{ type: "query", key: "tab", value: "productos" }], destination: "/logistica/catalogo-productos", permanent: false },
      // Precios de venta se trasladó a Logística (Williams 2026-12-01): los enlaces antiguos siguen funcionando
      { source: "/dashboard/ventas", has: [{ type: "query", key: "tab", value: "precios" }], destination: "/logistica/precios-venta", permanent: false },
      { source: "/ventas", has: [{ type: "query", key: "tab", value: "precios" }], destination: "/logistica/precios-venta", permanent: false },
      // Botón "Mundo Ventas" (perfil Logística / Soporte)
      { source: "/mundo-ventas", destination: "/ventas", permanent: false },
      { source: "/logistica/compras", destination: "/dashboard/compras?tab=ordenes", permanent: false },
      { source: "/logistica/almacen", destination: "/dashboard/almacen", permanent: false },
      { source: "/logistica/finanzas", destination: "/dashboard/compras", permanent: false },
      { source: "/logistica/produccion", destination: "/dashboard/produccion", permanent: false },
      { source: "/logistica/planilla", destination: "/dashboard/compras?tab=planilla", permanent: false },
    ];
  },
};
/** @type {import('next').NextConfig} */
const tauriConfig = { reactStrictMode: true, webpack, output: "export", images: { unoptimized: true } };

export default exportTauri ? tauriConfig : webConfig;
