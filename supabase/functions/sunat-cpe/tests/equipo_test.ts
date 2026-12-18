// Formato equipo (Williams 2026-12-06): los datos del equipo se agregan a la descripción del ítem.
// deno test -A supabase/functions/sunat-cpe/tests/equipo_test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { descripcionLinea, textoEquipo } from "../documento.ts";

Deno.test("textoEquipo arma el texto con los campos llenos", () => {
  assertEquals(
    textoEquipo({ nombre: "REMOLCADOR DE CARRO MINERO ECO MINE 3000", color: "AZUL", motor: "300/RONCO", serie: "WH174MN-2 29462712", capacidad: "4TN" }),
    "REMOLCADOR DE CARRO MINERO ECO MINE 3000 · Color: AZUL · Motor/Marca: 300/RONCO · N° de serie: WH174MN-2 29462712 · Capacidad: 4TN",
  );
});

Deno.test("textoEquipo omite campos vacíos y sin equipo devuelve vacío", () => {
  assertEquals(textoEquipo({ nombre: "CV-3000", color: "", motor: " ", serie: "", capacidad: "4TN" }), "CV-3000 · Capacidad: 4TN");
  assertEquals(textoEquipo(undefined), "");
});

Deno.test("descripcionLinea: línea de equipo usa solo los datos del formulario, sin repetir el producto", () => {
  const equipo = { nombre: "REMOLCADOR DE CARRO MINERO MODELO ECO MINE 3000", color: "ROJO", motor: "300/RONCO", serie: "WH1174MN 2 290780190", capacidad: "4TN" };
  assertEquals(
    descripcionLinea({ productoNombre: "REMOLCADOR RONCO ROJO", descripcion: "REMOLCADOR RONCO ROJO", equipo }),
    "REMOLCADOR DE CARRO MINERO MODELO ECO MINE 3000 · Color: ROJO · Motor/Marca: 300/RONCO · N° de serie: WH1174MN 2 290780190 · Capacidad: 4TN",
  );
});

Deno.test("descripcionLinea: repuesto sin equipo no repite el mismo texto", () => {
  assertEquals(descripcionLinea({ productoNombre: "Vidrio templado", descripcion: "vidrio templado" }), "Vidrio templado");
  assertEquals(descripcionLinea({ productoNombre: "Vidrio", descripcion: "Incoloro 8mm" }), "Vidrio - Incoloro 8mm");
});
