ALTER TABLE "Document" ADD COLUMN "idempotencyKey" UUID;
CREATE UNIQUE INDEX "Document_idempotencyKey_key" ON "Document"("idempotencyKey");
