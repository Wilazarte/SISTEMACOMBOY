import { Loader2 } from "lucide-react";

// Pantalla de carga navideña: logo COMBOY VID, Papanoel y nieve. Solo CSS y SVG, sin dependencias.
const COPOS = Array.from({ length: 46 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: -((i * 1.7) % 14),
  dur: 9 + ((i * 2.3) % 8),
  size: 3 + ((i * 5) % 6),
  opacity: 0.35 + ((i * 7) % 6) / 10,
}));

export function PapanoelSvg({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 200 230" className={className} style={style} role="img" aria-label="Papanoel">
      {/* Cuerpo: traje rojo */}
      <path d="M42 230 C36 180 52 140 100 134 C148 140 164 180 158 230 Z" fill="#C8102E" />
      <path d="M42 230 C36 180 52 140 100 134 C148 140 164 180 158 230 Z" fill="none" stroke="#8A0A1F" strokeWidth="3" />
      {/* Cinturón y hebilla */}
      <rect x="50" y="186" width="100" height="14" rx="4" fill="#1B1B1B" />
      <rect x="92" y="183" width="16" height="20" rx="3" fill="#E9B949" />
      <rect x="96" y="188" width="8" height="10" rx="1.5" fill="#1B1B1B" />
      {/* Ribete blanco del traje */}
      <path d="M62 230 C60 212 64 198 70 190" stroke="#FFFFFF" strokeWidth="5" fill="none" strokeLinecap="round" opacity="0.9" />
      <path d="M138 230 C140 212 136 198 130 190" stroke="#FFFFFF" strokeWidth="5" fill="none" strokeLinecap="round" opacity="0.9" />
      {/* Brazos con guantes */}
      <ellipse cx="50" cy="168" rx="13" ry="26" fill="#C8102E" transform="rotate(18 50 168)" />
      <ellipse cx="150" cy="168" rx="13" ry="26" fill="#C8102E" transform="rotate(-18 150 168)" />
      <circle cx="46" cy="190" r="9" fill="#FFFFFF" />
      <circle cx="154" cy="190" r="9" fill="#FFFFFF" />
      {/* Cabeza */}
      <circle cx="100" cy="96" r="36" fill="#F5C9A3" />
      {/* Gorro rojo con ribete y pompón */}
      <path d="M66 84 C60 40 96 14 138 34 C146 40 150 52 150 60 C132 54 112 56 96 70 C86 76 76 80 66 84 Z" fill="#C8102E" />
      <path d="M68 92 C62 66 74 52 100 54 C126 52 140 66 134 92 Z" fill="#FFFFFF" />
      <path d="M68 92 C62 66 74 52 100 54 C126 52 140 66 134 92" fill="none" stroke="#E6E6E6" strokeWidth="2" />
      <circle cx="146" cy="44" r="13" fill="#FFFFFF" />
      {/* Barba y bigote */}
      <path d="M66 98 C64 124 80 136 100 136 C120 136 136 124 134 98 C128 112 120 118 100 118 C80 118 72 112 66 98 Z" fill="#FFFFFF" />
      <ellipse cx="100" cy="112" rx="22" ry="8" fill="#FFFFFF" />
      <ellipse cx="100" cy="110" rx="14" ry="4" fill="#F0F0F0" />
      {/* Ojos, mejillas y nariz */}
      <circle cx="86" cy="92" r="3.6" fill="#1B1B1B" />
      <circle cx="114" cy="92" r="3.6" fill="#1B1B1B" />
      <circle cx="87" cy="91" r="1" fill="#FFFFFF" />
      <circle cx="115" cy="91" r="1" fill="#FFFFFF" />
      <ellipse cx="78" cy="104" rx="6" ry="4" fill="#F28B82" opacity="0.6" />
      <ellipse cx="122" cy="104" rx="6" ry="4" fill="#F28B82" opacity="0.6" />
      <circle cx="100" cy="102" r="4" fill="#E88F7A" />
    </svg>
  );
}

const CSS = `
@keyframes cv-nieve { 0% { transform: translateY(-10vh); } 100% { transform: translateY(110vh); } }
@keyframes cv-balanceo { 0%, 100% { transform: rotate(-2deg) translateY(0); } 50% { transform: rotate(2deg) translateY(-6px); } }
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

      {/* Papanoel y logo */}
      <div className="relative flex flex-col items-center">
        <PapanoelSvg className="h-40 w-auto drop-shadow-lg" style={{ animation: "cv-balanceo 3s ease-in-out infinite" }} />
        <img
          src="/assets/comboy-vid-logo-navidad.png"
          alt="COMBOY VID"
          className="mt-3 h-40 w-auto rounded-2xl shadow-2xl"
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
