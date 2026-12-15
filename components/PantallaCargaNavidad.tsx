import { Loader2 } from "lucide-react";

// Pantalla de carga: imagen navideña COMBOY VID a pantalla completa. Sin dependencias.
export default function PantallaCargaNavidad({ texto = "Cargando datos…" }: { texto?: string }) {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-end gap-4 bg-[#EEF0F4] px-6 pb-16 text-[#0F1B33]"
      style={{ backgroundImage: "url(/assets/fondo-navidad-logo.png)", backgroundSize: "cover", backgroundPosition: "center" }}
    >
      <p className="flex items-center gap-2 rounded-full bg-white/80 px-4 py-2 text-sm font-semibold shadow">
        <Loader2 size={15} className="animate-spin" /> {texto}
      </p>
      <p className="max-w-2xl text-center text-lg font-semibold italic text-[#0F1B33] drop-shadow-[0_1px_2px_rgba(255,255,255,0.9)]">
        Gracias, usuarios y trabajadores, por su esfuerzo y compromiso este año. Juntos construimos el 2027: nuevos proyectos, más motivación y más minería.
      </p>
    </div>
  );
}
