"use client";

// PRODUCCIÓN › COSTO DE PRODUCCIÓN › Gastos operativos del período (pedido de Williams 2026-12-05).
// Administración, ventas, marketing y gestión del mes. Se prorratean a cada equipo según la base de Parámetros
// (unidades fabricadas o % sobre el costo de producción). Solo SOPORTE y FINANZAS ingresan gastos.
// Además muestra las compras de Finanzas que todavía no están vinculadas al catálogo maestro.

import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "@/components/ui";
import {
  CATEGORIAS_GASTO,
  S,
  comprasSinVincular,
  gastosPeriodo,
  guardarGastoPeriodo,
  type CompraSinVincular,
  type ConfigCosto,
  type GastoPeriodo,
} from "@/lib/costoProduccion";
import { Alerta, Boton, Celda, Entrada, Etiqueta, Lista, Tabla, Tarjeta } from "./piezas";

const hoyPeriodo = () => new Date().toISOString().slice(0, 7);

export function GastosOperativos({ config, edita }: { config: ConfigCosto; edita: boolean }) {
  const [periodo, setPeriodo] = useState(hoyPeriodo());
  const [lista, setLista] = useState<GastoPeriodo[]>([]);
  const [sinVincular, setSinVincular] = useState<CompraSinVincular[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [f, setF] = useState({ categoria: "ADMINISTRACION" as GastoPeriodo["categoria"], descripcion: "", monto: "", referencia: "" });
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    gastosPeriodo(periodo)
      .then((d) => vivo && setLista(d))
      .catch((e) => toast((e as Error).message, "error"))
      .finally(() => vivo && setCargando(false));
    return () => {
      vivo = false;
    };
  }, [periodo, recarga]);

  useEffect(() => {
    comprasSinVincular()
      .then(setSinVincular)
      .catch(() => setSinVincular(null));
  }, []);

  const totales = useMemo(() => {
    const t: Record<string, number> = {};
    lista.forEach((g) => (t[g.categoria] = (t[g.categoria] ?? 0) + Number(g.monto)));
    return t;
  }, [lista]);
  const total = lista.reduce((s, g) => s + Number(g.monto), 0);

  const agregar = async () => {
    setOcupado(true);
    try {
      await guardarGastoPeriodo(
        { periodo, categoria: f.categoria, descripcion: f.descripcion.trim(), monto: Number(f.monto) || 0, referencia: f.referencia.trim() || null },
        `Gasto operativo del período ${periodo}: ${f.descripcion.trim()}`,
      );
      setF({ ...f, descripcion: "", monto: "", referencia: "" });
      setRecarga((n) => n + 1);
      toast("Gasto registrado. Las hojas abiertas del período se recalcularon.");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setOcupado(false);
    }
  };

  const quitar = async (g: GastoPeriodo) => {
    const motivo = window.prompt("Motivo para quitar este gasto (mínimo 10 caracteres):", "");
    if (!motivo || motivo.trim().length < 10) return;
    setOcupado(true);
    try {
      await guardarGastoPeriodo({ id: g.id, periodo: g.periodo, categoria: g.categoria, descripcion: g.descripcion, monto: Number(g.monto), quitar: true }, motivo);
      setRecarga((n) => n + 1);
      toast("Gasto quitado (queda en la bitácora).");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="grid gap-4">
      <Tarjeta
        titulo="Gastos operativos del período"
        accion={<span className="text-[11px]">Base de reparto: {config.base_reparto === "PORCENTAJE" ? `${Math.round(config.pct_gastos_operativos * 1000) / 10} % sobre costo de producción` : "unidades fabricadas en el período"}</span>}
      >
        <div className="grid gap-3 p-4 sm:grid-cols-[180px_1fr]">
          <Etiqueta texto="Período" ayuda="Mes al que pertenecen los gastos">
            <Entrada type="month" value={periodo} onChange={(e) => setPeriodo(e.target.value)} />
          </Etiqueta>
          <div className="grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-5">
            {CATEGORIAS_GASTO.map((c) => (
              <div key={c.id} className="rounded-md border border-tema-borde p-2">
                <div className="text-[11px] text-tema-sec">{c.nombre}</div>
                <div className="font-semibold">{S(totales[c.id] ?? 0)}</div>
              </div>
            ))}
          </div>
        </div>

        {edita && (
          <div className="grid gap-3 border-t border-tema-borde p-4 sm:grid-cols-2 lg:grid-cols-[170px_1fr_140px_150px_auto]">
            <Etiqueta texto="Categoría">
              <Lista value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value as GastoPeriodo["categoria"] })}>
                {CATEGORIAS_GASTO.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </Lista>
            </Etiqueta>
            <Etiqueta texto="Descripción">
              <Entrada value={f.descripcion} placeholder="Ej. Planilla administrativa, alquiler oficina" onChange={(e) => setF({ ...f, descripcion: e.target.value })} />
            </Etiqueta>
            <Etiqueta texto="Monto (S/ sin IGV)">
              <Entrada type="number" min={0} step="0.01" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} />
            </Etiqueta>
            <Etiqueta texto="Referencia">
              <Entrada value={f.referencia} placeholder="N° factura / recibo" onChange={(e) => setF({ ...f, referencia: e.target.value })} />
            </Etiqueta>
            <div className="flex items-end">
              <Boton variante="acero" onClick={() => void agregar()} disabled={ocupado || !f.descripcion.trim() || !(Number(f.monto) >= 0) || f.monto === ""}>
                {ocupado ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} Agregar
              </Boton>
            </div>
          </div>
        )}

        {cargando ? (
          <p className="p-4 text-[13px]">Cargando…</p>
        ) : lista.length === 0 ? (
          <p className="p-4 text-[13px] text-tema-sec">Aún no hay gastos registrados para {periodo}. Las hojas de ese mes no tienen gastos operativos hasta que se ingresen.</p>
        ) : (
          <Tabla head={["Categoría", "Descripción", "Referencia", "Monto", ""]}>
            {lista.map((g) => (
              <tr key={g.id}>
                <Celda>{CATEGORIAS_GASTO.find((c) => c.id === g.categoria)?.nombre ?? g.categoria}</Celda>
                <Celda>{g.descripcion}</Celda>
                <Celda className="text-tema-sec">{g.referencia ?? "—"}</Celda>
                <Celda className="whitespace-nowrap font-semibold">{S(Number(g.monto))}</Celda>
                <Celda>
                  {edita && (
                    <button onClick={() => void quitar(g)} disabled={ocupado} className="rounded p-1 hover:bg-tema-borde/50" aria-label="Quitar gasto">
                      <Trash2 size={14} />
                    </button>
                  )}
                </Celda>
              </tr>
            ))}
            <tr>
              <Celda className="font-bold" >Total del período</Celda>
              <Celda />
              <Celda />
              <Celda className="font-bold">{S(total)}</Celda>
              <Celda />
            </tr>
          </Tabla>
        )}
        <p className="px-4 pb-3 pt-2 text-[11px] text-tema-texto/70">
          Los gastos se quitan con motivo (no se borran: quedan en la bitácora). Cada cambio recalcula las hojas abiertas del mes.
        </p>
      </Tarjeta>

      <Tarjeta titulo="Compras sin vincular al catálogo maestro" accion={<span className="text-[11px]">Para que el costo de producción jale el precio de compra</span>}>
        {sinVincular === null ? (
          <p className="p-4 text-[13px] text-tema-sec">Sin acceso a esta lista o no disponible.</p>
        ) : sinVincular.length === 0 ? (
          <p className="p-4 text-[13px]">Todas las líneas de compras están vinculadas al catálogo.</p>
        ) : (
          <>
            <Alerta tono="acero">
              Estos nombres aparecen en compras directas, facturas u OC sin producto del catálogo. Vincúlelos en Logística › Catálogo (o corrija el nombre) para que Costo de Producción tome su precio.
            </Alerta>
            <Tabla head={["Nombre en compra", "Veces", "Último documento", "Última fecha"]}>
              {sinVincular.slice(0, 200).map((c) => (
                <tr key={c.nombre}>
                  <Celda className="font-semibold">{c.nombre}</Celda>
                  <Celda>{c.veces}</Celda>
                  <Celda className="text-tema-sec">{c.ultimo_documento ?? "—"}</Celda>
                  <Celda className="text-tema-sec">{c.ultima_fecha ?? "—"}</Celda>
                </tr>
              ))}
            </Tabla>
          </>
        )}
      </Tarjeta>
    </div>
  );
}
