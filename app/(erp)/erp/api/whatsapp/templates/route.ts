import { handler } from "@/lib/erp-comercial/api";
import { prisma } from "@/lib/erp-comercial/prisma";
import { crearPlantillaMeta, listarPlantillasMeta, waConfigurado } from "@/lib/erp-comercial/whatsapp";
import { variablesUsadas } from "@/lib/erp-comercial/templates";

export const dynamic = "force-dynamic";

// Plantillas APROBADAS en Meta (para escribir fuera de la ventana de 24h)
export const GET = handler(async () => {
  if (!waConfigurado()) return [];
  return listarPlantillasMeta();
});

// Ejemplos que Meta pide para revisar la plantilla (una por variable, en orden)
const EJEMPLOS: Record<string, string> = {
  nombre: "Jorge",
  empresa: "Ferreteria El Constructor SAC",
  equipo: "Grupo Electrogeno 7.5 kVA",
  precio: "S/ 7,402.20",
  vendedor: "Carlos Mendoza",
  fecha: "15 nov 2026",
  region: "Lima",
};

/** Nombre interno de Meta: minusculas, sin tildes, guion bajo */
function slugMeta(nombre: string) {
  return nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 512);
}

// Crea la plantilla en Meta (queda en revision) y la guarda en el sistema
export const POST = handler(async (req: Request) => {
  const b = await req.json();
  if (!b.nombre || !b.contenido) throw new Error("Nombre y contenido son obligatorios");
  if (!waConfigurado()) throw new Error("WhatsApp no esta configurado en Vercel");
  const metaName = slugMeta(String(b.metaTemplateName || b.nombre));
  if (!metaName) throw new Error("El nombre de la plantilla no tiene letras o numeros validos");

  // {nombre} -> {{1}}, {empresa} -> {{2}}... en el orden en que aparecen
  const vars = [...new Set(variablesUsadas(b.contenido))];
  const cuerpo = b.contenido.replace(/\{(\w+)\}/g, (_: string, v: string) => `{{${vars.indexOf(v) + 1}}}`);
  const idioma = b.idioma || "es";
  const categoria = b.categoria === "OFERTA" ? "MARKETING" : "UTILITY";

  const meta = await crearPlantillaMeta({
    nombre: metaName,
    idioma,
    categoria,
    cuerpo,
    ejemplos: vars.map((v) => EJEMPLOS[v] ?? "ejemplo"),
  });

  const plantilla = await prisma.plantilla.create({
    data: { nombre: b.nombre, categoria: b.categoria || "OFERTA", contenido: b.contenido, metaTemplateName: metaName, idioma },
  });
  return { plantilla, meta: { id: meta.id, status: meta.status ?? "PENDING" } };
});
