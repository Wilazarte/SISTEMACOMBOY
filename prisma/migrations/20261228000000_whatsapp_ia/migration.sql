-- WhatsApp oficial + IA en chats: pausa por cliente (respuesta manual o pedido de humano)
ALTER TABLE "Cliente" ADD COLUMN IF NOT EXISTS "iaPausada" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Cliente" ADD COLUMN IF NOT EXISTS "iaPausadaMotivo" TEXT;
