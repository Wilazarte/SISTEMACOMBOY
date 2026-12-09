import "./erp-comercial.css";
import { Toaster } from "sonner";

// ERP Comercial dentro del ERP principal (Williams 2026-12-09): ya no tiene encabezado ni menú propios.
// El marco (barra superior, chat, accesos) lo pone el layout de (dashboard); la navegación es el INICIO de Comercial
// (lib/inicioModulos.ts, módulo "ventas"). Este layout solo aplica el estilo del CRM y las notificaciones.
export default function ErpComercialLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="erp-comercial font-sans">
      {children}
      <Toaster theme="light" richColors position="top-right" />
    </div>
  );
}
