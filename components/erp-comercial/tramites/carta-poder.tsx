"use client";
// Carta poder para recoger la placa (trámite PLACA). Se abre en la vista previa del ERP (mostrarPDF).
import { useEffect, useRef } from "react";
import { FileText } from "lucide-react";
import { Button } from "@/components/erp-comercial/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/erp-comercial/ui/card";
import { generarCartaPoderPlaca } from "@/lib/erp-comercial/carta-poder";
import { mostrarPDF } from "@/lib/visorPdf";

interface Props {
  codigo: string;
  placa: string | null;
  clienteNombre: string;
  clienteDocumento: string;
  fechaRegistro: string;
  /** true cuando se llega desde "Nuevo trámite": abre la vista previa sola. */
  abrirAlEntrar?: boolean;
}

export function CartaPoderPlaca({ codigo, placa, clienteNombre, clienteDocumento, fechaRegistro, abrirAlEntrar }: Props) {
  const abierto = useRef(false);

  function abrir() {
    const doc = generarCartaPoderPlaca({ placa, clienteNombre, clienteDocumento, fecha: fechaRegistro });
    mostrarPDF(doc, `Carta poder ${codigo}${placa ? ` ${placa}` : ""}`);
  }

  useEffect(() => {
    if (abrirAlEntrar && !abierto.current) {
      abierto.current = true;
      abrir();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Card>
      <CardHeader><CardTitle>Carta poder</CardTitle></CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3 text-sm">
        <Button variant="secondary" onClick={abrir}><FileText />Ver carta poder</Button>
        <span className="text-xs text-muted-foreground">
          Recoge: Williams Lazarte Colque (DNI 71050681). Firma del cliente {clienteNombre || ""} y huella. {placa ? "" : "Sin placa aún: se completa a mano."}
        </span>
      </CardContent>
    </Card>
  );
}
