-- GENERATED: partial indexes Prisma cannot express. Appended to the init migration.
CREATE UNIQUE INDEX IF NOT EXISTS "appointments_employee_appointmentDate_startTime_partial" ON "appointments" ("employee", "appointmentDate", "startTime") WHERE "status" IN ('upcoming', 'started', 'ongoing', 'rescheduled');
CREATE UNIQUE INDEX IF NOT EXISTS "customertimecorrections_org_id_decisionActor_decisionOperationI" ON "customertimecorrections" ("org_id", "decisionActor", "decisionOperationId") WHERE "decisionOperationId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "mails_org_id_operationId_partial" ON "mails" ("org_id", "operationId") WHERE "operationId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "messages_chatId_operationId_partial" ON "messages" ("chatId", "operationId") WHERE "operationId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "nvautomationruns_automation_id_event_id_definitionVersion_parti" ON "nvautomationruns" ("automation_id", "event_id", "definitionVersion") WHERE "event_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "nvbusinesspayments_org_id_operationId_partial" ON "nvbusinesspayments" ("org_id", "operationId") WHERE "operationId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "nvdeskshifts_org_id_deviceId_partial" ON "nvdeskshifts" ("org_id", "deviceId") WHERE "status" IN ('active', 'prepared', 'ready');
CREATE UNIQUE INDEX IF NOT EXISTS "nvdeskshifts_org_id_operator_id_partial" ON "nvdeskshifts" ("org_id", "operator_id") WHERE "status" IN ('active', 'prepared', 'ready');
CREATE UNIQUE INDEX IF NOT EXISTS "nvproducts_org_id_sku_partial" ON "nvproducts" ("org_id", "sku") WHERE "sku" IS NOT NULL;
