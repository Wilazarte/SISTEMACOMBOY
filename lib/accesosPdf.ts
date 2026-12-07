"use client";

// =====================================================================
// Formulario de acceso al sistema para imprimir (PDF desde el navegador).
// Datos del formulario + políticas de uso, de privacidad (Ley 29733) y de uso responsable,
// aceptación con consecuencias legales, y espacios para firma y huella.
// Texto legal: revisar con el asesor legal antes de usarlo en producción.
// =====================================================================

import { EMPRESA } from "./empresa";
import type { AccesoSistema } from "./accesos";
import { MODULOS_ACCESO } from "./accesos";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const fechaLarga = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

const POLITICAS = `
<h3>1. Política de uso del sistema</h3>
<ul>
<li>La cuenta es personal e intransferible. Está prohibido compartir el correo o la contraseña, ingresar con la cuenta de otra persona o dejar la sesión abierta en equipos ajenos.</li>
<li>El sistema se usa solo para las funciones del módulo asignado. Cada acción queda registrada con su nombre (bitácora).</li>
<li>La información de la empresa (productos, precios, costos, stock, clientes, proveedores, planillas y documentos) es confidencial. No se copia, envía ni extrae fuera de la empresa sin autorización escrita.</li>
<li>Está prohibido alterar registros ajenos, eliminar información sin autorización, intentar vulnerar controles de acceso o instalar programas no autorizados en los equipos de la empresa.</li>
<li>La contraseña debe tener al menos 8 caracteres, combinar letras y números, y cambiarse si existe sospecha de que se conoce.</li>
</ul>
<h3>2. Política de privacidad y protección de datos personales</h3>
<p>De acuerdo con la <b>Ley N.° 29733, Ley de Protección de Datos Personales</b>, y su reglamento (D.S. N.° 003-2013-JUS), usted autoriza a <b>${esc(EMPRESA.razonSocial)}</b> (RUC ${EMPRESA.ruc}) a tratar sus datos personales: nombres, DNI, correo, número de WhatsApp, puesto, fechas de ingreso y cese, y módulo asignado. La finalidad es administrar su acceso al sistema, controlar la trazabilidad de sus acciones y comunicarse con usted por motivos de trabajo.</p>
<p>Sus datos se conservan mientras dure la relación laboral o el acceso y, después, por el plazo que exija la ley. Usted puede ejercer sus derechos de acceso, rectificación, cancelación y oposición escribiendo a ${esc(EMPRESA.email)}. Sus datos no se comparten con terceros, salvo obligación legal.</p>
<h3>3. Política de uso responsable</h3>
<ul>
<li>Usted se compromete a usar el sistema de buena fe, para fines laborales y con la información exacta.</li>
<li>Debe reportar de inmediato cualquier incidente de seguridad, contraseña comprometida o uso indebido que conozca.</li>
<li>Al cesar en sus funciones, la cuenta se desactiva en la fecha indicada y debe devolver cualquier información, equipo o credencial de la empresa.</li>
</ul>
<h3>4. Consecuencias del mal uso</h3>
<p>El incumplimiento de estas políticas puede dar lugar a suspensión inmediata del acceso, sanciones disciplinarias conforme al Reglamento Interno de Trabajo y a la Ley de Productividad y Competitividad Laboral (TUO, D.S. N.° 003-97-TR), hasta el despido por falta grave. Además, según el caso, puede generar responsabilidad civil por los daños causados y responsabilidad penal, por ejemplo por delitos informáticos (Ley N.° 30096, modificada por la Ley N.° 30171) o por la violación de datos personales o de secretos empresariales.</p>
<h3>5. Aceptación</h3>
<p>Declaro haber leído y comprendido las políticas de uso del sistema, de privacidad y de uso responsable. Acepto sus términos y entiendo las consecuencias legales y disciplinarias de su incumplimiento. Autorizo el tratamiento de mis datos personales en los términos indicados.</p>`;

/** HTML imprimible del formulario de acceso. Se abre en ventana nueva y se imprime o guarda como PDF. */
export function htmlFormularioAcceso(a: AccesoSistema): string {
  const nombreMod = (v: string) => MODULOS_ACCESO.find((m) => m.value === v)?.label ?? v;
  const extras = (a.modulos_extra ?? []).map(nombreMod);
  const modulo = nombreMod(a.modulo) + (extras.length ? ` (principal) + ${extras.join(", ")}` : "");
  const fila = (k: string, v: string) => `<tr><th>${k}</th><td>${esc(v || "—")}</td></tr>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>Acceso al sistema · ${esc(a.nombre_completo)}</title>
<style>
  @page { size: A4; margin: 16mm 15mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 11px; line-height: 1.45; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #11212D; padding-bottom: 6px; margin-bottom: 10px; }
  header .empresa { font-weight: 700; font-size: 13px; color: #11212D; }
  header .titulo { text-align: right; font-size: 14px; font-weight: 700; color: #800021; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
  th, td { border: 1px solid #999; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { width: 22%; background: #eef1f4; font-weight: 600; }
  h2 { font-size: 12px; background: #11212D; color: #fff; padding: 3px 6px; margin: 10px 0 6px; }
  h3 { font-size: 11px; margin: 8px 0 3px; color: #11212D; }
  p, li { text-align: justify; }
  ul { margin: 2px 0 4px 16px; padding: 0; }
  .firmas { display: flex; gap: 24px; margin-top: 22px; }
  .firmas div { flex: 1; text-align: center; }
  .linea { border-top: 1px solid #111; height: 58px; }
  .huella { border: 1px solid #111; height: 80px; width: 60mm; margin: 0 auto; }
  .pie { margin-top: 10px; font-size: 9px; color: #555; }
  .aviso { font-size: 9px; color: #555; margin-top: 4px; }
</style></head><body onload="window.print()">
<header>
  <div><div class="empresa">${esc(EMPRESA.razonSocial)}</div><div>RUC ${EMPRESA.ruc}</div></div>
  <div class="titulo">FORMULARIO DE ACCESO AL SISTEMA<br><span style="font-size:10px;color:#333">Versión de políticas ${esc(a.politicas_version)}</span></div>
</header>
<h2>1. Datos del trabajador</h2>
<table>
  ${fila("Nombre completo", a.nombre_completo)}
  ${fila("DNI (verificado RENIEC)", a.dni)}
  ${fila("WhatsApp", a.celular)}
  ${fila("Correo (usuario de ingreso)", a.correo)}
  ${fila("Puesto", a.puesto)}
</table>
<h2>2. Acceso asignado</h2>
<table>
  ${fila("Módulo asignado", modulo)}
  ${fila("Fecha de inicio", fechaLarga(a.fecha_inicio))}
  ${fila("Fecha de cese", a.fecha_cese ? fechaLarga(a.fecha_cese) : "Sin fecha (indefinida)")}
</table>
<p class="aviso">La cuenta se desactiva automáticamente en la fecha de cese. Nunca se borra: se conserva el historial de sus acciones.</p>
<h2>3. Políticas</h2>
${POLITICAS}
<h2>4. Firma y aceptación</h2>
<p>Firmo en señal de conformidad y de aceptación de las políticas de uso, de privacidad y de uso responsable, asumiendo las consecuencias legales de su incumplimiento.</p>
<div class="firmas">
  <div><div class="linea"></div>Firma del trabajador<br>${esc(a.nombre_completo)}<br>DNI ${a.dni}</div>
  <div><div class="huella"></div>Huella dactilar (índice derecho)</div>
  <div><div class="linea"></div>Recibido por SOPORTE<br>Fecha: ____ / ____ / ________</div>
</div>
<div class="pie">Formulario N.° ${a.id.slice(0, 8).toUpperCase()} · Generado desde el ERP COMBOY VID. Conservar en el legajo del trabajador.</div>
</body></html>`;
}

/**
 * Imprime el formulario (o "Guardar como PDF") sin abrir otra ventana: se dibuja en un marco oculto de la
 * misma página, así el navegador no lo bloquea como ventana emergente (Williams 2026-12-07). El HTML llama
 * a window.print() al cargar, dentro del marco.
 */
export function imprimirFormularioAcceso(a: AccesoSistema): void {
  document.getElementById("marco-formulario-acceso")?.remove();
  const f = document.createElement("iframe");
  f.id = "marco-formulario-acceso";
  f.title = `Formulario de acceso ${a.nombre_completo}`;
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  f.srcdoc = htmlFormularioAcceso(a);
  document.body.appendChild(f);
  // se quita después: el diálogo de impresión puede seguir abierto un rato
  setTimeout(() => f.remove(), 120_000);
}
