import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/erp-comercial/prisma";
import { PageHeader } from "@/components/erp-comercial/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/erp-comercial/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/erp-comercial/ui/table";
import { Badge } from "@/components/erp-comercial/ui/badge";
import { Progress } from "@/components/erp-comercial/ui/progress";
import { ArchivarTramite, CambiarEstado, DocumentoVigente, EditarDatos, SubirPdf } from "@/components/erp-comercial/tramites/tramite-acciones";
import { EstadoTramite } from "@/components/erp-comercial/tramites/estado";
import { CartaPoderPlaca } from "@/components/erp-comercial/tramites/carta-poder";
import { celularMascara, celularPeru, estadoDesc, estadoLabel, esTipo, progreso, TIPOS_DOCUMENTO, TIPOS_TRAMITE, vehiculoTexto } from "@/lib/erp-comercial/tramites";
import { fecha } from "@/lib/erp-comercial/utils";

export const dynamic = "force-dynamic";

export default async function TramiteDetalle({ params, searchParams }: { params: { id: string }; searchParams?: { carta?: string } }) {
  const t = await prisma.tramite.findUnique({
    where: { id: params.id },
    include: {
      cliente: true,
      historial: { orderBy: { fecha: "desc" } },
      documentos: { orderBy: [{ vigente: "desc" }, { createdAt: "desc" }], select: { id: true, tipo: true, nombre: true, bytes: true, version: true, vigente: true, subidoPor: true, createdAt: true } },
    },
  });
  if (!t || !esTipo(t.tipo)) notFound();
  const actividad = await prisma.portalAuditoria.findMany({
    where: { actor: `cliente:${t.clienteId}`, accion: { in: ["ingreso", "descarga", "confirmacion_incorrecta", "descarga_denegada", "codigo_incorrecto", "ALERTA_sesion_cerrada"] } },
    orderBy: { fecha: "desc" },
    take: 20,
  });
  const cel = celularPeru(t.cliente.telefono);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${TIPOS_TRAMITE[t.tipo].titulo} · ${t.codigo}`}
        subtitle={`${vehiculoTexto(t)}${t.placa ? ` · Placa ${t.placa}` : ""}`}
        actions={<><Link className="text-sm text-primary hover:underline" href="/erp/tramites">← Trámites</Link><ArchivarTramite id={t.id} archivado={t.archivado} /></>}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Estado</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <EstadoTramite tipo={t.tipo} estado={t.estado} className="px-3 py-1 text-sm" />
              {t.archivado && <Badge variant="secondary">Archivado (el cliente no lo ve)</Badge>}
              <span className="text-sm text-muted-foreground">{estadoDesc(t.tipo, t.estado)}</span>
            </div>
            <Progress value={progreso(t.tipo, t.estado)} />
            <CambiarEstado id={t.id} tipo={t.tipo} estado={t.estado} celular={cel ? celularMascara(cel) : "sin celular válido"} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Cliente</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <Link className="font-semibold text-primary hover:underline" href={`/erp/clientes/${t.clienteId}`}>{t.cliente.razonSocial}</Link>
            <div>{t.cliente.tipoDocumento} {t.cliente.documento}</div>
            <div>Celular: {cel ? `+${cel}` : <span className="text-rose-700">no válido: no podrá ingresar al portal</span>}</div>
            {t.cliente.tipoDocumento !== "DNI" && <div className="text-amber-800">El portal solo acepta clientes con DNI.</div>}
            <div className="pt-2 text-xs text-muted-foreground">Antes de cambiar el celular del cliente, confirme su identidad con el DNI físico (evita el robo de cuenta por duplicado de chip).</div>
          </CardContent>
        </Card>
      </div>

      {t.tipo === "PLACA" && (
        <CartaPoderPlaca
          codigo={t.codigo}
          placa={t.placa}
          clienteNombre={t.cliente.razonSocial}
          clienteDocumento={t.cliente.documento}
          fechaRegistro={t.createdAt.toISOString()}
          abrirAlEntrar={searchParams?.carta === "1"}
        />
      )}

      <Card>
        <CardHeader><CardTitle>Documentos PDF</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <SubirPdf id={t.id} />
          <p className="text-xs text-muted-foreground">Si sube otro del mismo tipo, el anterior queda archivado como versión antigua. Los documentos nunca se borran.</p>
          {t.documentos.length > 0 && (
            <Table>
              <THead><TR><TH>Documento</TH><TH>Versión</TH><TH>Subido</TH><TH>Estado</TH><TH></TH></TR></THead>
              <TBody>
                {t.documentos.map((d) => (
                  <TR key={d.id} className={d.vigente ? "" : "opacity-60"}>
                    <TD><a className="text-primary hover:underline" href={`/erp/api/tramites/documentos/${d.id}`} target="_blank" rel="noopener">{d.nombre}</a><div className="text-xs text-muted-foreground">{TIPOS_DOCUMENTO[d.tipo] ?? d.tipo} · {Math.round(d.bytes / 1024)} KB</div></TD>
                    <TD>v{d.version}</TD>
                    <TD className="text-xs">{fecha(d.createdAt, true)}<div>{d.subidoPor}</div></TD>
                    <TD>{d.vigente ? <Badge variant="success" className="text-emerald-800">Visible al cliente</Badge> : <Badge variant="secondary">Archivado</Badge>}</TD>
                    <TD><DocumentoVigente id={d.id} vigente={d.vigente} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Datos del vehículo</CardTitle></CardHeader>
        <CardContent>
          <EditarDatos id={t.id} datos={{ categoria: t.categoria, concesionario: t.concesionario, vehiculo: t.vehiculo, serie: t.serie, motor: t.motor, placa: t.placa, nota: t.nota }} />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Historial</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-3 border-l-2 pl-4">
              {t.historial.map((h) => (
                <li key={h.id} className="text-sm">
                  <div className="text-xs text-muted-foreground">{fecha(h.fecha, true)} · {h.usuario ?? "—"}</div>
                  <div className="font-semibold">{estadoLabel(t.tipo, h.estado)}</div>
                  {h.nota && <div className="text-muted-foreground">{h.nota}</div>}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Actividad del cliente en el portal</CardTitle></CardHeader>
          <CardContent>
            {actividad.length === 0 ? <p className="text-sm text-muted-foreground">El cliente aún no ingresó al portal.</p> : (
              <Table>
                <THead><TR><TH>Fecha</TH><TH>Acción</TH><TH>Detalle</TH></TR></THead>
                <TBody>{actividad.map((a) => <TR key={a.id} className={a.accion.startsWith("ALERTA") ? "bg-rose-500/10" : ""}><TD className="text-xs">{fecha(a.fecha, true)}</TD><TD className="text-xs">{a.accion}</TD><TD className="text-xs">{a.detalle}</TD></TR>)}</TBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
