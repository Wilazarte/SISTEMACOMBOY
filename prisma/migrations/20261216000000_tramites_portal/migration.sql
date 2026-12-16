-- Trámites vehiculares (TIVe y placas) + portal de clientes (2026-12-16). Solo crea tablas nuevas: no cambia ni borra datos existentes.

-- CreateTable
CREATE TABLE "Tramite" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "categoria" TEXT NOT NULL DEFAULT '',
    "concesionario" TEXT NOT NULL DEFAULT '',
    "vehiculo" TEXT NOT NULL DEFAULT '',
    "serie" TEXT NOT NULL DEFAULT '',
    "motor" TEXT NOT NULL DEFAULT '',
    "placa" TEXT NOT NULL DEFAULT '',
    "nota" TEXT NOT NULL DEFAULT '',
    "archivado" BOOLEAN NOT NULL DEFAULT false,
    "creadoPor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tramite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TramiteHistorial" (
    "id" TEXT NOT NULL,
    "tramiteId" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "nota" TEXT NOT NULL DEFAULT '',
    "usuario" TEXT,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TramiteHistorial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TramiteDocumento" (
    "id" TEXT NOT NULL,
    "tramiteId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "contenido" BYTEA NOT NULL,
    "sha256" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "vigente" BOOLEAN NOT NULL DEFAULT true,
    "subidoPor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TramiteDocumento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortalCodigo" (
    "id" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "expira" TIMESTAMP(3) NOT NULL,
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "usado" BOOLEAN NOT NULL DEFAULT false,
    "ip" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalCodigo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortalSesion" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "expira" TIMESTAMP(3) NOT NULL,
    "ultimoUso" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fallos" INTEGER NOT NULL DEFAULT 0,
    "ip" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalSesion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortalLimite" (
    "id" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalLimite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortalAuditoria" (
    "id" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "accion" TEXT NOT NULL,
    "detalle" TEXT NOT NULL DEFAULT '',
    "ip" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "PortalAuditoria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tramite_codigo_key" ON "Tramite"("codigo");

-- CreateIndex
CREATE INDEX "Tramite_clienteId_idx" ON "Tramite"("clienteId");

-- CreateIndex
CREATE INDEX "TramiteHistorial_tramiteId_idx" ON "TramiteHistorial"("tramiteId");

-- CreateIndex
CREATE INDEX "TramiteDocumento_tramiteId_idx" ON "TramiteDocumento"("tramiteId");

-- CreateIndex
CREATE INDEX "PortalCodigo_clienteId_idx" ON "PortalCodigo"("clienteId");

-- CreateIndex
CREATE UNIQUE INDEX "PortalSesion_tokenHash_key" ON "PortalSesion"("tokenHash");

-- CreateIndex
CREATE INDEX "PortalSesion_clienteId_idx" ON "PortalSesion"("clienteId");

-- CreateIndex
CREATE INDEX "PortalLimite_clave_createdAt_idx" ON "PortalLimite"("clave", "createdAt");

-- CreateIndex
CREATE INDEX "PortalAuditoria_fecha_idx" ON "PortalAuditoria"("fecha");

-- CreateIndex
CREATE INDEX "PortalAuditoria_actor_idx" ON "PortalAuditoria"("actor");

-- AddForeignKey
ALTER TABLE "Tramite" ADD CONSTRAINT "Tramite_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TramiteHistorial" ADD CONSTRAINT "TramiteHistorial_tramiteId_fkey" FOREIGN KEY ("tramiteId") REFERENCES "Tramite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TramiteDocumento" ADD CONSTRAINT "TramiteDocumento_tramiteId_fkey" FOREIGN KEY ("tramiteId") REFERENCES "Tramite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Correlativo de los códigos TIVE-AAAA-00001 / PLACA-AAAA-00001
CREATE SEQUENCE IF NOT EXISTS "tramite_codigo_seq" START 1;

-- Auditoría inmutable: no se puede editar ni borrar
CREATE OR REPLACE FUNCTION portal_auditoria_inmutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La auditoria del portal no se puede modificar ni borrar';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER portal_auditoria_sin_cambios BEFORE UPDATE OR DELETE ON "PortalAuditoria"
  FOR EACH ROW EXECUTE FUNCTION portal_auditoria_inmutable();

-- Los documentos de los clientes nunca se borran (solo se archivan con vigente = false)
CREATE OR REPLACE FUNCTION tramite_documento_sin_borrar() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Los documentos de tramites no se borran: archivelos';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER tramite_documento_no_delete BEFORE DELETE ON "TramiteDocumento"
  FOR EACH ROW EXECUTE FUNCTION tramite_documento_sin_borrar();
