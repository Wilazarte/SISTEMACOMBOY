"use client";
// Trámites vehiculares (TIVe y placas): formularios del equipo en /erp/tramites.
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArchiveRestore, FileUp, Loader2, Plus, Save } from "lucide-react";
import { Button } from "@/components/erp-comercial/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/erp-comercial/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/erp-comercial/ui/input";
import { api } from "@/lib/erp-comercial/api-client";
import { MSG_DNI_8, nombreDesdeDni, verificarDni } from "@/lib/dni";
import { CATEGORIAS, CONCESIONARIOS_SUGERIDOS, MAX_PDF, TIPOS, TIPOS_DOCUMENTO, TIPOS_TRAMITE, type TipoTramite } from "@/lib/erp-comercial/tramites";

function useEnvio() {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  async function enviar<T>(fn: () => Promise<T>, ok?: (r: T) => string | null | undefined) {
    setOcupado(true);
    try {
      const r = await fn();
      const m = ok?.(r);
      if (m) toast.success(m);
      router.refresh();
      return r;
    } catch (e) {
      toast.error((e as Error).message);
      return undefined;
    } finally {
      setOcupado(false);
    }
  }
  return { ocupado, enviar, router };
}

/** Tipo de vehículo + concesionario + modelo/serie/motor/placa (compartido por crear y editar). */
function CamposVehiculo({ f, set }: { f: Record<string, string>; set: (k: string, v: string) => void }) {
  return (
    <>
      <Field label="Tipo de vehículo">
        <Select value={f.categoria} onChange={(e) => set("categoria", e.target.value)}>
          <option value="">Elegir…</option>
          {Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      <Field label="Concesionario / marca">
        <Input list="concesionarios" value={f.concesionario} onChange={(e) => set("concesionario", e.target.value.toUpperCase())} placeholder="RONCO, ASYA, KATERS…" />
        <datalist id="concesionarios">{CONCESIONARIOS_SUGERIDOS.map((c) => <option key={c} value={c} />)}</datalist>
      </Field>
      <Field label="Modelo, cilindrada y color"><Input value={f.vehiculo} onChange={(e) => set("vehiculo", e.target.value)} placeholder="Ej. 200cc roja" /></Field>
      <Field label="N.° de serie / VIN"><Input value={f.serie} onChange={(e) => set("serie", e.target.value.toUpperCase())} /></Field>
      <Field label="N.° de motor"><Input value={f.motor} onChange={(e) => set("motor", e.target.value.toUpperCase())} /></Field>
      <Field label="Placa (si ya tiene)"><Input value={f.placa} onChange={(e) => set("placa", e.target.value.toUpperCase())} placeholder="Ej. 1234-AB" /></Field>
    </>
  );
}

export function NuevoTramite({ cliente, trigger }: { cliente?: { id: string; nombre: string; documento: string }; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { ocupado, enviar, router } = useEnvio();
  const [f, setF] = useState<Record<string, string>>({ tipo: "TIVE", dni: "", nombre: "", celular: "", categoria: "", concesionario: "", vehiculo: "", serie: "", motor: "", placa: "", notaInicial: "" });
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  // Autocompletar nombres con RENIEC (Decolecta) al escribir el DNI. No sobrescribe si el DNI ya está en Clientes.
  const [aviso, setAviso] = useState<{ tipo: "ok" | "info" | "error"; texto: string } | null>(null);
  const [buscandoDni, setBuscandoDni] = useState(false);
  const ultimoDni = useRef("");
  async function buscarDni(dni: string) {
    if (dni.length !== 8 || dni === ultimoDni.current) return;
    ultimoDni.current = dni;
    setBuscandoDni(true);
    setAviso(null);
    try {
      const c = await api<{ existe: boolean; nombre: string }>(`/erp/api/tramites/cliente-dni?dni=${dni}`, "GET");
      if (c.existe) {
        setAviso({ tipo: "info", texto: `Este DNI ya está en Clientes (${c.nombre}). Se usará ese cliente.` });
        return;
      }
      const r = await verificarDni(dni);
      setF((p) => (p.dni === dni && !p.nombre ? { ...p, nombre: nombreDesdeDni(r) } : p));
      setAviso({ tipo: "ok", texto: "Nombres tomados de RENIEC. Puede corregirlos a mano." });
    } catch (e) {
      setAviso({ tipo: "error", texto: (e as Error).message || MSG_DNI_8 });
    } finally {
      setBuscandoDni(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button><Plus />Nuevo trámite</Button>}</DialogTrigger>
      <DialogContent title="Nuevo trámite" description="TIVe (tarjeta de propiedad) o placa. El cliente lo verá en comboyvid.com/clientes con su DNI." className="max-w-2xl">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Trámite" className="sm:col-span-2">
            <Select value={f.tipo} onChange={(e) => set("tipo", e.target.value)}>
              {TIPOS.map((t) => <option key={t} value={t}>{TIPOS_TRAMITE[t].titulo} · {TIPOS_TRAMITE[t].nombre}</option>)}
            </Select>
          </Field>
          {cliente ? (
            <div className="rounded-md border p-3 text-sm sm:col-span-2">Cliente: <b>{cliente.nombre}</b> · DNI {cliente.documento}</div>
          ) : (
            <>
              <Field label="DNI del cliente">
                <Input
                  inputMode="numeric"
                  maxLength={8}
                  value={f.dni}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, "");
                    set("dni", v);
                    if (v.length === 8) void buscarDni(v);
                  }}
                />
                {buscandoDni && <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Consultando RENIEC…</span>}
                {aviso && <span className={`mt-1 block text-xs ${aviso.tipo === "error" ? "text-red-600" : aviso.tipo === "ok" ? "text-emerald-700" : "text-muted-foreground"}`}>{aviso.texto}</span>}
              </Field>
              <Field label="Celular (recibe el código SMS)"><Input inputMode="tel" value={f.celular} onChange={(e) => set("celular", e.target.value)} placeholder="Solo si es cliente nuevo" /></Field>
              <Field label="Nombres y apellidos" className="sm:col-span-2"><Input value={f.nombre} onChange={(e) => set("nombre", e.target.value)} placeholder="Solo si el DNI no está en Clientes" /></Field>
            </>
          )}
          <CamposVehiculo f={f} set={set} />
          <Field label="Nota inicial (la ve el cliente)" className="sm:col-span-2"><Input value={f.notaInicial} onChange={(e) => set("notaInicial", e.target.value)} placeholder="Ej. Expediente recibido en planta Arequipa" /></Field>
        </div>
        <Button
          disabled={ocupado}
          onClick={async () => {
            const r = await enviar(() => api<{ id: string; codigo: string }>("/erp/api/tramites", "POST", { ...f, clienteId: cliente?.id }), (x) => `Trámite ${x.codigo} creado`);
            if (r) {
              setOpen(false);
              // Placa: al registrar se abre la carta poder lista para firmar (ver carta-poder.tsx)
              router.push(`/erp/tramites/${r.id}${f.tipo === "PLACA" ? "?carta=1" : ""}`);
            }
          }}
        >
          {ocupado ? <Loader2 className="animate-spin" /> : <Plus />}Crear trámite
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function CambiarEstado({ id, tipo, estado, celular }: { id: string; tipo: TipoTramite; estado: string; celular: string }) {
  const { ocupado, enviar } = useEnvio();
  const [e, setE] = useState(estado);
  const [nota, setNota] = useState("");
  const [avisar, setAvisar] = useState(true);
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
      <Field label="Nuevo estado">
        <Select value={e} onChange={(x) => setE(x.target.value)}>
          {Object.entries(TIPOS_TRAMITE[tipo].estados).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
      </Field>
      <Field label="Nota para el cliente (opcional)"><Input value={nota} onChange={(x) => setNota(x.target.value)} placeholder="Ej. Título SUNARP N.° 2026-01234567" /></Field>
      <Button
        disabled={ocupado}
        onClick={() =>
          enviar(() => api<{ sms: string | null }>(`/erp/api/tramites/${id}`, "PATCH", { accion: "estado", estado: e, nota, avisar }), (r) => {
            setNota("");
            return `Estado actualizado. ${r.sms ?? ""}`;
          })
        }
      >
        {ocupado ? <Loader2 className="animate-spin" /> : <Save />}Actualizar
      </Button>
      <label className="flex items-center gap-2 text-sm sm:col-span-3">
        <input type="checkbox" checked={avisar} onChange={(x) => setAvisar(x.target.checked)} /> Avisar al cliente por SMS ({celular})
      </label>
    </div>
  );
}

export function EditarDatos({ id, datos }: { id: string; datos: Record<string, string> }) {
  const { ocupado, enviar } = useEnvio();
  const [f, setF] = useState<Record<string, string>>(datos);
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <CamposVehiculo f={f} set={set} />
      <Field label="Nota fija para el cliente" className="sm:col-span-3"><Textarea rows={2} value={f.nota} onChange={(e) => set("nota", e.target.value)} /></Field>
      <div className="sm:col-span-3">
        <Button variant="secondary" disabled={ocupado} onClick={() => enviar(() => api(`/erp/api/tramites/${id}`, "PATCH", { accion: "datos", ...f }), () => "Datos guardados")}>
          {ocupado ? <Loader2 className="animate-spin" /> : <Save />}Guardar datos
        </Button>
        <span className="ml-3 text-xs text-muted-foreground">Para descargar, el cliente escribe esta placa (o los 4 últimos del VIN si aún no hay placa).</span>
      </div>
    </div>
  );
}

export function SubirPdf({ id }: { id: string }) {
  const { ocupado, enviar } = useEnvio();
  const [tipo, setTipo] = useState("TIVE");
  const [nombre, setNombre] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1.4fr_auto] sm:items-end">
      <Field label="Tipo">
        <Select value={tipo} onChange={(e) => setTipo(e.target.value)}>
          {Object.entries(TIPOS_DOCUMENTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      <Field label="Nombre que verá el cliente"><Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Tarjeta de propiedad electrónica" /></Field>
      <Field label="PDF (máx. 4 MB)"><Input type="file" accept="application/pdf,.pdf" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} /></Field>
      <Button
        disabled={ocupado || !archivo}
        onClick={() => {
          if (!archivo) return;
          if (archivo.size > MAX_PDF) return toast.error("El PDF pesa más de 4 MB. Comprímalo antes de subirlo.");
          const fd = new FormData();
          fd.set("pdf", archivo);
          fd.set("tipo", tipo);
          fd.set("nombre", nombre);
          return enviar(() => api<{ version: number }>(`/erp/api/tramites/${id}/documentos`, "POST", fd), (r) => `PDF subido (versión ${r.version}). El cliente ya puede descargarlo.`);
        }}
      >
        {ocupado ? <Loader2 className="animate-spin" /> : <FileUp />}Subir PDF
      </Button>
    </div>
  );
}

export function DocumentoVigente({ id, vigente }: { id: string; vigente: boolean }) {
  const { ocupado, enviar } = useEnvio();
  return (
    <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => enviar(() => api(`/erp/api/tramites/documentos/${id}`, "PATCH", { vigente: !vigente }), () => (vigente ? "Archivado: el cliente ya no lo ve (no se borró)" : "Restaurado: el cliente vuelve a verlo"))}>
      {vigente ? <Archive /> : <ArchiveRestore />}{vigente ? "Archivar" : "Restaurar"}
    </Button>
  );
}

export function ArchivarTramite({ id, archivado }: { id: string; archivado: boolean }) {
  const { ocupado, enviar } = useEnvio();
  return (
    <Button variant="outline" disabled={ocupado} onClick={() => enviar(() => api(`/erp/api/tramites/${id}`, "PATCH", { accion: "archivar" }), () => (archivado ? "Trámite restaurado" : "Trámite archivado (oculto para el cliente)"))}>
      {archivado ? <ArchiveRestore /> : <Archive />}{archivado ? "Restaurar trámite" : "Archivar trámite"}
    </Button>
  );
}
