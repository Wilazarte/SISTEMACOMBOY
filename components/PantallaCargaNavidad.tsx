import { Loader2 } from "lucide-react";

// Pantalla de carga: imagen navideña COMBOY VID a pantalla completa. Sin dependencias.
export default function PantallaCargaNavidad({ texto = "Cargando datos…" }: { texto?: string }) {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-end gap-3 bg-[#EEF0F4] pb-16 text-[#0F1B33]"
      style={{ backgroundImage: "url(/assets/fondo-navidad-logo.png)", backgroundSize: "cover", backgroundPosition: "center" }}
    >
      <p className="flex items-center gap-2 rounded-full bg-white/80 px-4 py-2 text-sm font-semibold shadow">
        <Loader2 size={15} className="animate-spin" /> {texto}
      </p>
      <p className="max-w-xl rounded-xl bg-white/80 px-5 py-3 text-center text-base italic shadow">
        Gracias por su esfuerzo este año. Juntos construimos el 2027: más compromiso, más innovación y más minería.
      </p>
    </div>
  );
}
