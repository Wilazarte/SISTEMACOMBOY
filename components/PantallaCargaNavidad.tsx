import { Loader2 } from "lucide-react";

// Pantalla de carga navideña: logo COMBOY VID navideño y nieve. Solo CSS, sin dependencias.
const COPOS = Array.from({ length: 46 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: -((i * 1.7) % 14),
  dur: 9 + ((i * 2.3) % 8),
  size: 3 + ((i * 5) % 6),
  opacity: 0.35 + ((i * 7) % 6) / 10,
}));

const CSS = `
@keyframes cv-nieve { 0% { transform: translateY(-10vh); } 100% { transform: translateY(110vh); } }
@keyframes cv-brillo { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
`;

export default function PantallaCargaNavidad({ texto = "Cargando datos…" }: { texto?: string }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-5 overflow-hidden bg-[#06141B] text-[#CCD0CF]">
      <style>{CSS}</style>

      {/* Nieve */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {COPOS.map((c, i) => (
          <span
            key={i}
            className="absolute top-0 block rounded-full bg-white"
            style={{
              left: `${c.left}%`,
              width: c.size,
              height: c.size,
              opacity: c.opacity,
              animation: `cv-nieve ${c.dur}s linear ${c.delay}s infinite`,
            }}
          />
        ))}
      </div>

      {/* Logo navideño */}
      <div className="relative flex flex-col items-center">
        <img
          src="/assets/comboy-vid-logo-navidad.png"
          alt="COMBOY VID"
          className="h-56 w-auto rounded-2xl shadow-2xl"
          style={{ animation: "cv-brillo 2.6s ease-in-out infinite" }}
        />
      </div>

      <p className="relative flex items-center gap-2 text-sm">
        <Loader2 size={15} className="animate-spin" /> {texto}
      </p>
      <p className="relative text-xs tracking-wide text-[#7FB3B8]">¡Feliz Navidad y próspero Año Nuevo!</p>
    </div>
  );
}
