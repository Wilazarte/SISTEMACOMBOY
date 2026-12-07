"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, MapPin, Paperclip, Truck } from "lucide-react";
import { ErpStatsCard, ErpTable, ErpTd } from "@/components/erp";
import { Button, Field, Input, Modal, Textarea, ejecutar, toast } from "@/components/ui";
import {
  KEYS,
  abrirArchivo,
  faltaGuiaTransporte,
  fechaPE,
  hoy,
  origenSugeridoOC,
  registrarTransporteOC,
  soles,
  subirBaucher,
  useRol,
  useStore,
} from "@/lib/storage";
import type { OrdenCompra, Proveedor, TransporteCompra } from "@/lib/types";

// Logística › Seguimiento › Guías de transporte (Williams, 2026-12-07): "cada compra fuera de la ciudad de Arequipa
// debe requerir su guía de transportes: la guía o código de guía, peso, número de paquetes, algún detalle, empresa de
// transporte, fecha de envío y costo del envío". Almacén no registra el ingreso de esas OC sin la guía, y el costo del
// envío se suma al precio de compra que ve Comercial (SQL 20270116). Solo agrega el dato a la OC: no toca pagos ni stock.

type Vista = "pendientes" | "registradas" | "locales";

const vacio = (): TransporteCompra => ({ fueraArequipa: true, conIgv: true, fechaEnvio: hoy() });

export function GuiasTransporte() {
  const [rol] = useRol();
  const ordenes = useStore<OrdenCompra[]>(KEYS.ORDENES, []);
  const proveedores = useStore<Proveedor[]>(KEYS.PROVEEDORES, []);
  const [vista, setVista] = useState<Vista>("pendientes");
  const [abierta, setAbierta] = useState<OrdenCompra | null>(null);
  const [f, setF] = useState<TransporteCompra>(vacio());
  const [subiendo, setSubiendo] = useState(false);

  // Solo OC de mercadería que aún importan: no las anuladas ni las que nacen de una compra con stock ya ingresada
  const activas = useMemo(() => ordenes.filter((o) => !o.compraId).sort((a, b) => b.fecha.localeCompare(a.fecha)), [ordenes]);
  const grupos = useMemo(() => {
    const pendientes: OrdenCompra[] = [];
    const registradas: OrdenCompra[] = [];
    const locales: OrdenCompra[] = [];
    for (const o of activas) {
      const origen = origenSugeridoOC(o, proveedores);
      if (o.transporte?.fueraArequipa && !faltaGuiaTransporte(o)) registradas.push(o);
      else if (o.transporte && !o.transporte.fueraArequipa) locales.push(o);
      // Por revisar: marcada de fuera sin guía, o sugerida de fuera / sin dato y aún no ingresada a almacén
      else if (o.transporte?.fueraArequipa || (!o.ingresadaAlmacen && o.estado !== "FINALIZADA" && origen !== "LOCAL")) pendientes.push(o);
    }
    return { pendientes, registradas, locales };
  }, [activas, proveedores]);
  const lista = grupos[vista];
  const fleteMes = grupos.registradas
    .filter((o) => (o.transporte?.fechaEnvio ?? "").slice(0, 7) === hoy().slice(0, 7))
    .reduce((s, o) => s + (o.transporte?.costo ?? 0), 0);

  const abrir = (o: OrdenCompra) => {
    setAbierta(o);
    setF(o.transporte?.fueraArequipa ? { ...o.transporte } : vacio());
  };
  const cambiar = <K extends keyof TransporteCompra>(k: K, v: TransporteCompra[K]) => setF((x) => ({ ...x, [k]: v }));

  const adjuntar = async (archivo?: File) => {
    if (!archivo) return;
    setSubiendo(true);
    try {
      const { ref } = await subirBaucher(archivo, "guia-transporte");
      setF((x) => ({ ...x, archivo: ref, archivoNombre: archivo.name }));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSubiendo(false);
    }
  };

  const guardar = () => {
    if (!abierta) return;
    if (ejecutar(() => registrarTransporteOC(abierta.id, f, rol), `Guía de transporte de la ${abierta.numero} registrada`)) setAbierta(null);
  };
  const marcarLocal = (o: OrdenCompra) => ejecutar(() => registrarTransporteOC(o.id, { fueraArequipa: false }, rol), `${o.numero} marcada como compra local`);

  return (
    <div className="w-full space-y-4 text-white">
      <header className="rounded-xl border border-white/[0.08] glass-card px-5 py-4">
        <h1 className="text-2xl font-bold uppercase">Guías de transporte de compras</h1>
        <p className="text-[13px] text-[#9CA3AF]">
          Toda compra que llega de fuera de Arequipa necesita su guía de la agencia: código o archivo, peso, paquetes, empresa, fecha de envío y costo.
          Sin la guía, Almacén no puede registrar su ingreso. El costo del envío se suma al precio de compra que ve Comercial.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ErpStatsCard icono={<AlertTriangle size={18} />} titulo="Por revisar / sin guía" valor={String(grupos.pendientes.length)} alerta={grupos.pendientes.length > 0} />
        <ErpStatsCard icono={<Truck size={18} />} titulo="Con guía registrada" valor={String(grupos.registradas.length)} detalle={`Flete del mes ${soles(fleteMes)}`} />
        <ErpStatsCard icono={<MapPin size={18} />} titulo="Compras locales (Arequipa)" valor={String(grupos.locales.length)} />
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["pendientes", "Por revisar"],
            ["registradas", "Con guía"],
            ["locales", "Locales"],
          ] as const
        ).map(([v, t]) => (
          <button
            key={v}
            type="button"
            onClick={() => setVista(v)}
            className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold ${vista === v ? "grad-azul text-white" : "btn-glass text-[#D1D5DB]"}`}
          >
            {t}
          </button>
        ))}
      </div>

      <ErpTable
        tarjetas
        head={
          vista === "registradas"
            ? ["OC", "Proveedor", "Empresa", "Guía", "Envío", "Paquetes", "Peso", "Costo", "Registró", "Acción"]
            : ["OC", "Fecha", "Proveedor", "Origen", "Total", "Estado", "Acción"]
        }
        empty={lista.length === 0}
        vacio={vista === "pendientes" ? "No hay compras de fuera de Arequipa esperando guía." : vista === "registradas" ? "Aún no hay guías registradas." : "No hay compras marcadas como locales."}
      >
        {lista.map((o) => {
          const t = o.transporte;
          if (vista === "registradas" && t)
            return (
              <tr key={o.id}>
                <ErpTd className="font-semibold">{o.numero}</ErpTd>
                <ErpTd>{o.proveedor}</ErpTd>
                <ErpTd>{t.empresa}</ErpTd>
                <ErpTd>
                  {t.codigoGuia ?? "-"}
                  {t.archivo && (
                    <button type="button" onClick={() => abrirArchivo(t.archivo!)} className="ml-2 inline-flex items-center gap-1 text-[12px] text-[#60a5fa] underline">
                      <Paperclip size={12} /> ver
                    </button>
                  )}
                </ErpTd>
                <ErpTd>
                  {fechaPE(t.fechaEnvio ?? "")}
                  {t.origen ? ` · ${t.origen}` : ""}
                </ErpTd>
                <ErpTd>{t.paquetes}</ErpTd>
                <ErpTd>{t.pesoKg} kg</ErpTd>
                <ErpTd className="font-semibold">
                  {soles(t.costo ?? 0)}
                  <span className="ml-1 text-[11px] text-[#9CA3AF]">{t.conIgv === false ? "sin IGV" : "con IGV"}</span>
                </ErpTd>
                <ErpTd>{t.registradoPor || "-"}</ErpTd>
                <ErpTd>
                  <Button size="sm" variant="secondary" onClick={() => abrir(o)}>
                    Corregir
                  </Button>
                </ErpTd>
              </tr>
            );
          const sug = origenSugeridoOC(o, proveedores);
          return (
            <tr key={o.id}>
              <ErpTd className="font-semibold">{o.numero}</ErpTd>
              <ErpTd>{fechaPE(o.fecha)}</ErpTd>
              <ErpTd>{o.proveedor}</ErpTd>
              <ErpTd className={sug === "FUERA" ? "text-[#fbbf24]" : ""}>
                {t?.fueraArequipa ? "Fuera de Arequipa · falta guía" : sug === "FUERA" ? "Parece de fuera (dirección del proveedor)" : sug === "LOCAL" ? "Arequipa" : "Sin dato"}
              </ErpTd>
              <ErpTd>{soles(Number(o.total) || 0)}</ErpTd>
              <ErpTd>{o.ingresadaAlmacen ? "Ingresada a almacén" : o.estado}</ErpTd>
              <ErpTd>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" onClick={() => abrir(o)}>
                    <Truck size={14} /> Registrar guía
                  </Button>
                  {vista !== "locales" && (
                    <Button size="sm" variant="secondary" onClick={() => marcarLocal(o)}>
                      Es local
                    </Button>
                  )}
                </div>
              </ErpTd>
            </tr>
          );
        })}
      </ErpTable>

      <Modal open={!!abierta} onClose={() => setAbierta(null)} title={`Guía de transporte · ${abierta?.numero ?? ""}`} wide>
        {abierta && (
          <div className="space-y-3">
            <p className="text-[13px] text-plomo-500">
              {abierta.proveedor} · {soles(Number(abierta.total) || 0)}. Adjunte la guía o escriba su código; los demás datos son obligatorios.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Código de guía (N° de la agencia)">
                <Input value={f.codigoGuia ?? ""} onChange={(e) => cambiar("codigoGuia", e.target.value)} placeholder="Ej. 0045-123456" />
              </Field>
              <Field label="Archivo de la guía (foto o PDF)" hint={f.archivoNombre ? `Adjunto: ${f.archivoNombre}` : subiendo ? "Subiendo…" : undefined}>
                <Input type="file" accept="image/*,application/pdf" disabled={subiendo} onChange={(e) => void adjuntar(e.target.files?.[0])} />
              </Field>
              <Field label="Empresa de transporte">
                <Input value={f.empresa ?? ""} onChange={(e) => cambiar("empresa", e.target.value)} placeholder="Marvisur, Shalom, Grael…" />
              </Field>
              <Field label="Ciudad de origen">
                <Input value={f.origen ?? ""} onChange={(e) => cambiar("origen", e.target.value)} placeholder="Lima, Juliaca…" />
              </Field>
              <Field label="Fecha de envío">
                <Input type="date" max={hoy()} value={f.fechaEnvio ?? ""} onChange={(e) => cambiar("fechaEnvio", e.target.value)} />
              </Field>
              <Field label="Costo del envío (S/)" hint="0 si el proveedor pagó el flete">
                <Input type="number" min={0} step="0.01" value={f.costo ?? ""} onChange={(e) => cambiar("costo", e.target.value === "" ? undefined : Number(e.target.value))} />
              </Field>
              <Field label="Peso (kg)">
                <Input type="number" min={0} step="0.01" value={f.pesoKg ?? ""} onChange={(e) => cambiar("pesoKg", e.target.value === "" ? undefined : Number(e.target.value))} />
              </Field>
              <Field label="N° de paquetes">
                <Input type="number" min={1} step="1" value={f.paquetes ?? ""} onChange={(e) => cambiar("paquetes", e.target.value === "" ? undefined : Number(e.target.value))} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={f.conIgv !== false} onChange={(e) => cambiar("conIgv", e.target.checked)} />
              El costo del envío incluye IGV (factura o boleta de la agencia)
            </label>
            <Field label="Detalle (opcional)">
              <Textarea value={f.detalle ?? ""} onChange={(e) => cambiar("detalle", e.target.value)} placeholder="Estado de los bultos, flete contra entrega, observaciones…" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAbierta(null)}>
                Cancelar
              </Button>
              <Button onClick={guardar} disabled={subiendo}>
                <CheckCircle2 size={14} /> Guardar guía
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default GuiasTransporte;
