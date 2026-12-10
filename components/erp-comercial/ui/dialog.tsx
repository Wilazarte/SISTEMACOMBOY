"use client";
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/erp-comercial/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

// El modal se monta en document.body (Portal), fuera de <div class="erp-comercial">. Sin este contenedor los tokens
// de color (bg-card, border-input, bg-primary…) no existen dentro del modal y sale sin estilo. El contenedor lleva el
// mismo tema del ERP (data-tema del layout principal) para que el modal siga el tema elegido por el usuario.
function ErpModalRaiz({ children }: { children: React.ReactNode }) {
  const tema = typeof document !== "undefined" ? document.querySelector("[data-tema]")?.getAttribute("data-tema") ?? undefined : undefined;
  return (
    <div className="erp-comercial tema-planta tema-login font-sans" data-tema={tema}>
      {children}
    </div>
  );
}

export function DialogContent({
  className,
  children,
  title,
  description,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { title: string; description?: string }) {
  return (
    <DialogPrimitive.Portal>
      <ErpModalRaiz>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-50 grid max-h-[90vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-xl border bg-card p-6 text-foreground shadow-pop data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
            className,
          )}
          {...props}
        >
          <div>
            <DialogPrimitive.Title className="text-lg font-semibold">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Description className={description ? "text-sm text-muted-foreground" : "sr-only"}>
              {description || title}
            </DialogPrimitive.Description>
          </div>
          {children}
          <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
            <span className="sr-only">Cerrar</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </ErpModalRaiz>
    </DialogPrimitive.Portal>
  );
}
