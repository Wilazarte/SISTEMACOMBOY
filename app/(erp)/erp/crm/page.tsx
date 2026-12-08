import { prisma } from "@/lib/erp-comercial/prisma";
import { PageHeader } from "@/components/erp-comercial/shared";
import { Kanban, type KanbanCard } from "@/components/erp-comercial/crm/kanban";
import { ClienteForm } from "@/components/erp-comercial/clientes/cliente-form";
import { Button } from "@/components/erp-comercial/ui/button";
import { getConfig } from "@/lib/erp-comercial/config";
import { diasDesde, fecha } from "@/lib/erp-comercial/utils";
import { Plus } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function CrmPage() {
  const [clientes, vendedores, cfg] = await Promise.all([
    prisma.cliente.findMany({
      include: { vendedor: true, cotizaciones: { where: { estado: { in: ["BORRADOR", "ENVIADA"] } }, select: { total: true } } },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.vendedor.findMany({ where: { activo: true } }),
    getConfig(),
  ]);
  const cards: KanbanCard[] = clientes.map((c) => ({
    id: c.id, razonSocial: c.razonSocial, contacto: c.contacto, tipoCliente: c.tipoCliente, region: c.region, etapa: c.etapa,
    vendedor: c.vendedor?.nombre ?? null,
    montoAbierto: c.cotizaciones.reduce((s, q) => s + q.total, 0),
    diasSinContacto: diasDesde(c.ultimoContacto),
    proximoContacto: c.proximoContacto ? fecha(c.proximoContacto) : null,
  }));
  return (
    <div>
      <PageHeader
        title="Pipeline CRM"
        subtitle={`Arrastra las tarjetas entre etapas o cámbialas desde la tarjeta · alerta si hay ${cfg.diasSinContactoProspecto}+ días sin contacto`}
        actions={<ClienteForm vendedores={vendedores} trigger={<Button><Plus />Nuevo cliente</Button>} />}
      />
      {cards.length === 0 && (
        <p className="mb-4 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          Aún no hay clientes en el pipeline. Usa <strong>Nuevo cliente</strong> para agregar el primero en Prospecto; luego muévelo por las etapas a medida que avanza la venta.
        </p>
      )}
      <Kanban cards={cards} diasAlerta={Number(cfg.diasSinContactoProspecto)} />
    </div>
  );
}
