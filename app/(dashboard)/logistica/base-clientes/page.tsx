import { redirect } from "next/navigation";

// La base de clientes pasó a Comercial (2026-12-07). Este enlace antiguo sigue funcionando.
export default function BaseClientesRedirect() {
  redirect("/ventas/base-clientes");
}
