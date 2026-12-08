import { PageHeader } from "@/components/erp-comercial/shared";
import { ConfiguracionForm } from "@/components/erp-comercial/configuracion/form";
import { getConfig } from "@/lib/erp-comercial/config";

export const dynamic = "force-dynamic";

export default async function ConfiguracionPage() {
  const cfg = await getConfig();
  return (
    <div>
      <PageHeader title="Configuración de CRM y automatizaciones" subtitle="Días de seguimiento y envíos automáticos por WhatsApp" />
      <ConfiguracionForm inicial={cfg} />
    </div>
  );
}
