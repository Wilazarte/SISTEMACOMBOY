// Formato equipo (Williams 2026-12-06): los datos del equipo se agregan a la descripción del ítem.
// deno test -A supabase/functions/sunat-cpe/tests/equipo_test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { textoEquipo } from "../documento.ts";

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
