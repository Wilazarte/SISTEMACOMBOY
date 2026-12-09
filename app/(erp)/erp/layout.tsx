import type { Metadata } from "next";
import Link from "next/link";
import { Toaster } from "sonner";
import "../../(dashboard)/erp/erp-comercial.css";
import { MobileNav } from "@/components/erp-comercial/sidebar";

// ERP Comercial + WhatsApp: ya no tiene menú propio. Su navegación es el INICIO de Comercial
// (lib/inicioModulos.ts, módulo "ventas"), y esta barra sólo regresa a ese INICIO.
export const metadata: Metadata = {
  title: "COMBOY VID · Comercial",
  description: "Comercial, CRM y WhatsApp de COMBOY VID",
};

export const dynamic = "force-dynamic";

export default function ErpComercialLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="erp-comercial min-h-screen font-sans">
      <header className="no-print flex items-center justify-between border-b border-[#253745] bg-[#06141B] px-5 py-3 text-white">
        <Link href="/ventas" className="text-sm font-semibold tracking-wide hover:underline">
          ← COMBOY VID · Comercial
        </Link>
        <span className="text-xs text-[#9BA8AB]">ERP Comercial</span>
      </header>
      <MobileNav />
      <main className="print-area px-4 py-6 md:px-8">{children}</main>
      <Toaster theme="light" richColors position="top-right" />
    </div>
  );
}
