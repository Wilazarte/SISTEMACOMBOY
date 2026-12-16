import Link from "next/link";
import { CheckCircle2, Clock, FileWarning, IdCard } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/erp-comercial/prisma";
import { Empty, Kpi, PageHeader } from "@/components/erp-comercial/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/erp-comercial/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/erp-comercial/ui/table";
import { Input, Select } from "@/components/erp-comercial/ui/input";
import { Button } from "@/components/erp-comercial/ui/button";
import { NuevoTramite } from "@/components/erp-comercial/tramites/tramite-acciones";
import { EstadoTramite } from "@/components/erp-comercial/tramites/estado";
import { smsModoPrueba } from "@/lib/erp-comercial/portal";
import { TIPOS, TIPOS_TRAMITE, listo, terminado, vehiculoTexto } from "@/lib/erp-comercial/tramites";
import { fecha } from "@/lib/erp-comercial/utils";

export const dynamic = "force-dynamic";

export default async function TramitesPage({ searchParams }: { searchParams: { q?: string; tipo?: string; archivados?: string } }) {
  const q = (searchParams.q ?? "").trim().slice(0, 40);
  const tipo = TIPOS.includes(searchParams.tipo as never) ? searchParams.tipo : "";
  const where: Prisma.TramiteWhereInput = { archivado: searchParams.archivados === "1" };
  if (tipo) where.tipo = tipo;
  if (q)
    where.OR = [
      { codigo: { contains: q, mode: "insensitive" } },
      { placa: { contains: q, mode: "insensitive" } },
      { serie: { contains: q, mode: "insensitive" } },
      { concesionario: { contains: q, mode: "insensitive" } },
      { cliente: { documento: { contains: q } } },
      { cliente: { razonSocial: { contains: q, mode: "insensitive" } } },
    ];
  const [tramites, activos, pruebas] = await Promise.all([
    prisma.tramite.findMany({ where, include: { cliente: { select: { razonSocial: true, documento: true } }, _count: { select: { documentos: { where: { vigente: true } } } } }, orderBy: { updatedAt: "desc" }, take: 300 }),
    prisma.tramite.findMany({ where: { archivado: false }, select: { estado: true } }),
    smsModoPrueba() ? prisma.portalAuditoria.findMany({ where: { accion: "sms_prueba" }, orderBy: { fecha: "desc" }, take: 5 }) : Promise.resolve([]),
  ]);
  const enProceso = activos.filter((t) => !terminado(t.estado) && !listo(t.estado) && t.estado !== "OBSERVADO").length;
  const observados = activos.filter((t) => t.estado === "OBSERVADO").length;
  const listos = activos.filter((t) => listo(t.estado)).length;

  return (
    <div className="space-y-6">
      <PageHeader title="Trámites vehiculares" subtitle="TIVe (tarjeta de propiedad) y placas · el cliente los sigue en comboyvid.com/clientes" actions={<NuevoTramite />} />

      {smsModoPrueba() && (
        <Card className="border-amber-500/50">
          <CardContent className="space-y-2 p-4 text-sm">
            <div><b>SMS en modo prueba:</b> no se envía nada. Configure <code>SMS_PROVEEDOR</code> (Twilio o Infobip) en Vercel antes de abrir el portal a clientes. Últimos mensajes de prueba:</div>
            {pruebas.length === 0 ? <div className="text-muted-foreground">Ninguno todavía.</div> : pruebas.map((p) => <div key={p.id} className="font-mono text-xs">{fecha(p.fecha, true)} · {p.detalle}</div>)}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Activos" value={activos.length} icon={IdCard} />
        <Kpi label="En proceso" value={enProceso} icon={Clock} tone="violet" />
        <Kpi label="Observados" value={observados} icon={FileWarning} tone="amber" />
        <Kpi label="Listos" value={listos} icon={CheckCircle2} tone="green" />
      </div>

      <Card>
        <CardHeader>
          <form className="flex flex-wrap items-center gap-2" method="get">
            <Input name="q" defaultValue={q} placeholder="Buscar por DNI, nombre, código, placa, VIN o concesionario" className="min-w-[260px] flex-1" />
            <Select name="tipo" defaultValue={tipo} className="w-48">
              <option value="">Todos</option>
              {TIPOS.map((t) => <option key={t} value={t}>{TIPOS_TRAMITE[t].titulo}</option>)}
            </Select>
            <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="archivados" value="1" defaultChecked={searchParams.archivados === "1"} />Archivados</label>
            <Button type="submit" variant="secondary">Buscar</Button>
          </form>
        </CardHeader>
        <CardContent>
          {tramites.length === 0 ? (
            <Empty>No hay trámites{q ? " con esa búsqueda" : ". Cree el primero con “Nuevo trámite”"}.</Empty>
          ) : (
            <Table>
              <THead><TR><TH>Código</TH><TH>Seguimiento</TH><TH>Cliente</TH><TH>Vehículo</TH><TH>Estado</TH><TH>PDF</TH><TH>Actualizado</TH></TR></THead>
              <TBody>
                {tramites.map((t) => (
                  <TR key={t.id}>
                    <TD><Link className="font-semibold text-primary hover:underline" href={`/erp/tramites/${t.id}`}>{t.codigo}</Link></TD>
                    <TD className="text-xs">{TIPOS_TRAMITE[t.tipo as "TIVE"]?.titulo ?? t.tipo}</TD>
                    <TD>{t.cliente.razonSocial}<div className="text-xs text-muted-foreground">DNI {t.cliente.documento}</div></TD>
                    <TD>{vehiculoTexto(t)}<div className="text-xs text-muted-foreground">{t.placa || "Sin placa"}</div></TD>
                    <TD><EstadoTramite tipo={t.tipo} estado={t.estado} /></TD>
                    <TD>{t._count.documentos || "—"}</TD>
                    <TD className="text-xs">{fecha(t.updatedAt, true)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
