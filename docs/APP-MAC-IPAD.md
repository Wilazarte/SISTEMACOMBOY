# Apps para Mac y iPad

Estas apps abren el mismo ERP de la web (`sistemacomboy.vercel.app`). Los cambios de pantallas llegan solos al publicar en Vercel. Lo que sigue solo se hace cuando cambia el programa o el envoltorio.

## Mac (programa .dmg)

- Workflow: `.github/workflows/apple-mac.yml` ("App Mac (Tauri)").
- Cómo sale: Actions → *App Mac (Tauri)* → *Run workflow*. Publica un Release en modo **prerelease** con `COMBOY-ERP.dmg`, para Intel y Apple Silicon.
- No toca el actualizador de Windows: no genera `latest.json` y el Release no es "latest".
- Instalar: abrir el .dmg, arrastrar la app a Aplicaciones. La primera vez, clic derecho → **Abrir**.
- Sin firma de Apple el Mac muestra una advertencia. Para quitarla hace falta una cuenta de Apple Developer (99 USD al año) con certificado *Developer ID* y notarización. Secretos a crear: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`. Con eso el workflow firma y notariza solo.

## iPad (app de Capacitor, carpeta `ios/`)

- Se construye en una Mac con Xcode (Capacitor no compila iOS en Windows ni Linux).
- Pasos en la Mac:
  1. `npm ci`
  2. `npx cap sync ios`
  3. `npx cap open ios` (abre Xcode).
  4. En Xcode: pestaña *Signing & Capabilities* → elegir el equipo de Apple Developer.
  5. Conectar el iPad, elegirlo como destino y pulsar ▶.
- Para instalarla en iPads de la empresa sin conectarlos a Xcode: subir un build a **TestFlight** (requiere la cuenta de Apple Developer).
- Permisos ya declarados: cámara y fotos (`ios/App/App/Info.plist`), para fotos de guías y equipos.
- Sin señal: la capa offline de la app (SQLite y cola de sincronización) está pensada para Windows y Android. En iPad, la app abre la web en vivo; sin señal no trabaja offline. Está pendiente probarla en un iPad real.

## iPad sin app (alternativa inmediata)

Abrir `erp.comboyvid.com` en Safari → Compartir → *Agregar a pantalla de inicio*. Funciona sin cuenta de Apple Developer y usa el mismo icono del ERP.
