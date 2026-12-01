-- ObjectId-compatible ids: 8 hex chars of unix seconds + 16 random hex chars (24 total, time-sortable)
CREATE OR REPLACE FUNCTION generate_object_id() RETURNS varchar(24)
LANGUAGE sql VOLATILE AS $$
  SELECT lpad(to_hex(floor(extract(epoch FROM clock_timestamp()))::bigint), 8, '0')
      || substr(md5(random()::text || clock_timestamp()::text), 1, 16)
$$;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "accountings" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "transaction_id" TEXT,
    "owner_id" VARCHAR(24) NOT NULL,
    "customer_id" VARCHAR(24),
    "amount" DOUBLE PRECISION NOT NULL,
    "type" TEXT DEFAULT 'invoice',
    "status" TEXT DEFAULT 'pending',
    "dueDate" TIMESTAMPTZ(3),
    "transaction_date" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "description" TEXT DEFAULT '',
    "appointment_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accountings_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "activities" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24),
    "action" TEXT NOT NULL,
    "description" TEXT DEFAULT '',
    "type" TEXT DEFAULT 'system_event',
    "metadata" JSONB DEFAULT '{}',
    "timestamp" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entity" JSONB,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "aidatastores" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "userId" VARCHAR(24) NOT NULL,
    "userMessage" TEXT DEFAULT '',
    "aireplay" TEXT DEFAULT '',
    "aisession_id" TEXT DEFAULT '',
    "airole" TEXT DEFAULT '',
    "aiuseId" TEXT DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aidatastores_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "service_id" VARCHAR(24),
    "serviceVersion" DOUBLE PRECISION,
    "serviceSnapshot" JSONB,
    "startsAt" TIMESTAMPTZ(3),
    "endsAt" TIMESTAMPTZ(3),
    "timezone" TEXT,
    "bookingAttempt_id" VARCHAR(24),
    "history" JSONB DEFAULT '[]',
    "client" VARCHAR(24),
    "customer" VARCHAR(24),
    "employee" VARCHAR(24) NOT NULL,
    "createdBy" VARCHAR(24) NOT NULL,
    "appointmentDate" TIMESTAMPTZ(3) NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "status" TEXT DEFAULT 'upcoming',
    "bookingNotes" TEXT DEFAULT '',
    "title" TEXT DEFAULT '',
    "service" TEXT DEFAULT '',
    "location" TEXT DEFAULT '',
    "color" TEXT DEFAULT '#2563eb',
    "internalNotes" TEXT DEFAULT '',
    "aiSummary" TEXT DEFAULT '',
    "startedAt" TIMESTAMPTZ(3),
    "ongoingAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelledBy" VARCHAR(24),
    "rescheduledFromDate" TIMESTAMPTZ(3),
    "rescheduledFromStartTime" TEXT DEFAULT '',
    "rescheduledFromEndTime" TEXT DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "approvals" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "approval_id" TEXT,
    "type" TEXT DEFAULT 'other',
    "status" TEXT DEFAULT 'pending',
    "priority" TEXT DEFAULT 'medium',
    "requester_id" VARCHAR(24) NOT NULL,
    "approved_by_admin_id" VARCHAR(24),
    "description" TEXT DEFAULT '',
    "adminNote" TEXT DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approvals_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "attendances" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "timezone" TEXT,
    "location_id" TEXT,
    "sessions" JSONB DEFAULT '[]',
    "userId" VARCHAR(24) NOT NULL,
    "date" TEXT,
    "checkInTime" TIMESTAMPTZ(3),
    "checkOutTime" TIMESTAMPTZ(3),
    "totalWorkedMinutes" DOUBLE PRECISION DEFAULT 0,
    "isActiveSession" BOOLEAN DEFAULT false,
    "breakStartTime" TIMESTAMPTZ(3),
    "totalBreakMinutes" DOUBLE PRECISION DEFAULT 0,
    "isOnBreak" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendances_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "blocks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "employee" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT DEFAULT 'other',
    "startDateTime" TIMESTAMPTZ(3) NOT NULL,
    "endDateTime" TIMESTAMPTZ(3) NOT NULL,
    "note" TEXT,
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blocks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businesshelpfeedbacks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "articleKey" TEXT NOT NULL,
    "helpful" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "businesshelpfeedbacks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businessoperationassets" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" VARCHAR(24) NOT NULL,
    "filename" TEXT,
    "mime" TEXT,
    "bytes" DOUBLE PRECISION,
    "content" BYTEA,
    "uploadedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "businessoperationassets_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businessrequestdrafts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "owner_id" VARCHAR(24) NOT NULL,
    "data" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "businessrequestdrafts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businesssetups" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "revision" DOUBLE PRECISION DEFAULT 1,
    "step" DOUBLE PRECISION DEFAULT 0,
    "sections" JSONB DEFAULT '{}',
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "businesssetups_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businesssupportattachments" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "ticket_id" VARCHAR(24) NOT NULL,
    "owner_id" VARCHAR(24) NOT NULL,
    "name" TEXT,
    "mime" TEXT,
    "bytes" DOUBLE PRECISION,
    "content" BYTEA,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "businesssupportattachments_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businesstaskdetails" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "task_id" VARCHAR(24) NOT NULL,
    "priority" TEXT DEFAULT 'normal',
    "team" TEXT,
    "checklist" JSONB DEFAULT '[]',
    "dependsOn" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "repeat" TEXT DEFAULT 'none',
    "nextTask_id" VARCHAR(24),
    "template_id" VARCHAR(24),
    "comments" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "businesstaskdetails_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businesstaskoperations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "actor_id" VARCHAR(24) NOT NULL,
    "task_id" VARCHAR(24) NOT NULL,
    "operationId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "nextTask_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "businesstaskoperations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businesstasktemplates" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "data" JSONB,
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "businesstasktemplates_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businessteamfiles" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "employee_id" VARCHAR(24) NOT NULL,
    "filename" TEXT,
    "bytes" DOUBLE PRECISION,
    "mime" TEXT,
    "content" BYTEA,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "businessteamfiles_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businessteamprofiles" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "employee_id" VARCHAR(24) NOT NULL,
    "location_id" TEXT,
    "firstName" TEXT,
    "lastName" TEXT,
    "dateOfBirth" TIMESTAMPTZ(3),
    "language" TEXT,
    "street" TEXT,
    "postalCode" TEXT,
    "city" TEXT,
    "country" TEXT,
    "emergencyContact" TEXT,
    "employmentType" TEXT,
    "startDate" TIMESTAMPTZ(3),
    "weeklyHours" DOUBLE PRECISION,
    "hourlyRate" DOUBLE PRECISION,
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "internalNote" TEXT,
    "notes" JSONB DEFAULT '[]',
    "history" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notifications" JSONB,
    "invitation" JSONB,
    "photo" JSONB,

    CONSTRAINT "businessteamprofiles_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "businessworkflows" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "owner_id" VARCHAR(24) NOT NULL,
    "kind" TEXT DEFAULT 'create_customer',
    "status" TEXT DEFAULT 'draft',
    "step" DOUBLE PRECISION DEFAULT 1,
    "data" JSONB,
    "customer_id" VARCHAR(24),
    "task_id" VARCHAR(24),
    "completedAt" TIMESTAMPTZ(3),
    "revision" DOUBLE PRECISION DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "businessworkflows_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "calendars" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "user_role" TEXT,
    "title" TEXT NOT NULL,
    "start_time" TIMESTAMPTZ(3) NOT NULL,
    "end_time" TIMESTAMPTZ(3) NOT NULL,
    "color" TEXT DEFAULT '#4f46e5',
    "allDay" BOOLEAN DEFAULT false,
    "notes" TEXT DEFAULT '',
    "related_appointment_id" VARCHAR(24),
    "related_owner_id" VARCHAR(24),
    "related_employee_id" VARCHAR(24),
    "googleEventId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calendars_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "calls" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "caller" VARCHAR(24) NOT NULL,
    "receiver" VARCHAR(24) NOT NULL,
    "chatId" VARCHAR(24),
    "type" TEXT DEFAULT 'audio',
    "status" TEXT DEFAULT 'ringing',
    "startedAt" TIMESTAMPTZ(3),
    "endedAt" TIMESTAMPTZ(3),
    "duration" DOUBLE PRECISION DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calls_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "chats" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "location_id" TEXT,
    "sharedDesk" BOOLEAN DEFAULT false,
    "name" TEXT,
    "claimedBy" VARCHAR(24),
    "type" TEXT DEFAULT 'direct',
    "participants" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "lastMessage" VARCHAR(24),
    "lastMessageText" TEXT DEFAULT '',
    "lastMessageAt" TIMESTAMPTZ(3),
    "unreadCount" JSONB DEFAULT '{}',
    "archivedBy" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "archivedInFolders" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chats_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "contacts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "workEmail" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" TEXT DEFAULT 'new',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "customers" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "email" TEXT DEFAULT '',
    "phone" TEXT DEFAULT '',
    "firstName" TEXT DEFAULT '',
    "lastName" TEXT DEFAULT '',
    "org_id" VARCHAR(24),
    "location" TEXT DEFAULT '',
    "marketingConsent" BOOLEAN DEFAULT false,
    "loyaltyPoints" DOUBLE PRECISION DEFAULT 0,
    "currency" TEXT DEFAULT 'EUR',
    "reminders" JSONB DEFAULT '[]',
    "koraInsight" TEXT DEFAULT '',
    "sampleKey" TEXT,
    "owner_id" VARCHAR(24) NOT NULL,
    "partner_id" VARCHAR(24),
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT DEFAULT '',
    "status" TEXT DEFAULT 'active',
    "totalSpend" DOUBLE PRECISION DEFAULT 0,
    "totalAppointments" DOUBLE PRECISION DEFAULT 0,
    "lastAppointment" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "preferences" JSONB,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "customertimecorrections" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24) NOT NULL,
    "attendance_id" VARCHAR(24) NOT NULL,
    "operationId" TEXT NOT NULL,
    "fingerprint" TEXT,
    "reason" TEXT,
    "baseRevision" TEXT,
    "sessionIndex" DOUBLE PRECISION,
    "original" JSONB,
    "status" TEXT DEFAULT 'pending',
    "decisionActor" VARCHAR(24),
    "decisionAt" TIMESTAMPTZ(3),
    "decisionReason" TEXT,
    "decisionOperationId" TEXT,
    "decisionFingerprint" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "proposed" JSONB,

    CONSTRAINT "customertimecorrections_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "customertimelocks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "revision" DOUBLE PRECISION DEFAULT 0,
    "lastOccurredAt" TIMESTAMPTZ(3),
    "lastOperationId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customertimelocks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "customertimeoperations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "user_id" VARCHAR(24) NOT NULL,
    "operationId" TEXT NOT NULL,
    "deviceId" TEXT,
    "kind" TEXT,
    "occurredAt" TIMESTAMPTZ(3),
    "receivedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "fingerprint" TEXT,
    "attendance_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customertimeoperations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "deals" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "partner_id" VARCHAR(24) NOT NULL,
    "customer_id" VARCHAR(24) NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "commission" DOUBLE PRECISION DEFAULT 0,
    "commissionRate" DOUBLE PRECISION DEFAULT 20,
    "status" TEXT DEFAULT 'open',
    "payoutStatus" TEXT DEFAULT 'pending',
    "closedAt" TIMESTAMPTZ(3),
    "notes" TEXT DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deals_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "earnings" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "stripeInvoiceId" TEXT,
    "partner_id" VARCHAR(24) NOT NULL,
    "deal_id" VARCHAR(24),
    "customer_id" VARCHAR(24),
    "plan_id" VARCHAR(24),
    "amount" DOUBLE PRECISION DEFAULT 0,
    "commission" DOUBLE PRECISION DEFAULT 0,
    "commissionRate" DOUBLE PRECISION DEFAULT 20,
    "status" TEXT DEFAULT 'pending',
    "paidAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "earnings_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "employees" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "userId" VARCHAR(24) NOT NULL,
    "owner_id" VARCHAR(24) NOT NULL,
    "position" TEXT DEFAULT 'Barber',
    "status" TEXT DEFAULT 'off',
    "daysOff" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "totalAppointments" DOUBLE PRECISION DEFAULT 0,
    "totalRevenue" DOUBLE PRECISION DEFAULT 0,
    "avgRating" DOUBLE PRECISION DEFAULT 0,
    "noShows" DOUBLE PRECISION DEFAULT 0,
    "utilizationRate" DOUBLE PRECISION DEFAULT 0,
    "koraGoAccess" BOOLEAN DEFAULT false,
    "last_working_date" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "workingHours" JSONB,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "folders" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "createdBy" VARCHAR(24) NOT NULL,
    "chats" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "folders_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "freeslots" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "employees_id" VARCHAR(24) NOT NULL,
    "owner_id" VARCHAR(24) NOT NULL,
    "slot_date" TIMESTAMPTZ(3) NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "isBooked" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "freeslots_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "inboxes" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "participants" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "isGroup" BOOLEAN DEFAULT false,
    "groupName" TEXT DEFAULT '',
    "messages" JSONB DEFAULT '[]',
    "lastMessage" TEXT DEFAULT '',
    "lastMessageAt" TIMESTAMPTZ(3),
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inboxes_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "koraagentconversations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "context" TEXT DEFAULT 'main',
    "messages" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "koraagentconversations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "koragos" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "old_employee_id" VARCHAR(24) NOT NULL,
    "status" TEXT DEFAULT 'invited',
    "role" TEXT DEFAULT 'Barber',
    "inviteToken" TEXT,
    "inviteTokenExpiry" TIMESTAMPTZ(3),
    "lastActive" TIMESTAMPTZ(3),
    "activatedAt" TIMESTAMPTZ(3),
    "deviceInfo" JSONB,
    "appVersion" TEXT DEFAULT '',
    "lastLocation" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "koragos_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "leads" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "converted_to_org_id" VARCHAR(24),
    "conversionOperationId" TEXT,
    "assignedAt" TIMESTAMPTZ(3),
    "assignmentHistory" JSONB DEFAULT '[]',
    "name" TEXT NOT NULL,
    "email" TEXT DEFAULT '',
    "phone" TEXT DEFAULT '',
    "company" TEXT DEFAULT '',
    "source" TEXT DEFAULT 'manual',
    "status" TEXT DEFAULT 'new',
    "score" DOUBLE PRECISION DEFAULT 0,
    "owner_id" VARCHAR(24),
    "territory_id" VARCHAR(24),
    "notes" TEXT DEFAULT '',
    "nextStep" TEXT,
    "nextActionAt" TIMESTAMPTZ(3),
    "lossReason" TEXT,
    "consentSource" TEXT,
    "estimatedValue" DOUBLE PRECISION DEFAULT 0,
    "converted_to_customer_id" VARCHAR(24),
    "website" TEXT DEFAULT '',
    "rating" DOUBLE PRECISION DEFAULT 0,
    "address" TEXT DEFAULT '',
    "businessType" TEXT DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "leaves" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user" VARCHAR(24) NOT NULL,
    "startDate" TIMESTAMPTZ(3) NOT NULL,
    "endDate" TIMESTAMPTZ(3) NOT NULL,
    "leaveType" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "totalDays" DOUBLE PRECISION NOT NULL,
    "attachments" JSONB DEFAULT '[]',
    "status" TEXT DEFAULT 'Pending',
    "reviewedBy" VARCHAR(24),
    "reviewNote" TEXT DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leaves_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "leavebalances" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user" VARCHAR(24) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "casualLeave" JSONB,
    "sickLeave" JSONB,
    "annualVacation" JSONB,

    CONSTRAINT "leavebalances_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "mails" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "operationId" TEXT,
    "org_id" VARCHAR(24),
    "location_id" TEXT,
    "sharedDesk" BOOLEAN DEFAULT false,
    "from" VARCHAR(24) NOT NULL,
    "to" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "toEmails" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "subject" TEXT DEFAULT '',
    "body" TEXT DEFAULT '',
    "attachments" JSONB DEFAULT '[]',
    "isDraft" BOOLEAN DEFAULT false,
    "isStarredBy" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "isReadBy" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "deletedBy" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "archivedBy" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "snoozedBy" JSONB DEFAULT '[]',
    "labels" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emailDelivery" JSONB,

    CONSTRAINT "mails_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "messages" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "operationId" TEXT,
    "chatId" VARCHAR(24) NOT NULL,
    "sender" VARCHAR(24) NOT NULL,
    "text" TEXT DEFAULT '',
    "attachments" JSONB DEFAULT '[]',
    "messageType" TEXT DEFAULT 'text',
    "isReadBy" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "replyTo" VARCHAR(24),
    "deletedFor" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "isEdited" BOOLEAN DEFAULT false,
    "editedAt" TIMESTAMPTZ(3),
    "isDeletedForEveryone" BOOLEAN DEFAULT false,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "mobileappsettings" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appearance" JSONB,
    "preferences" JSONB,
    "notifications" JSONB,
    "security" JSONB,

    CONSTRAINT "mobileappsettings_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "mobilebugreports" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "org_id" VARCHAR(24) NOT NULL,
    "experience" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "diagnostics" JSONB,
    "attachmentContent" BYTEA,
    "status" TEXT DEFAULT 'new',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attachment" JSONB,

    CONSTRAINT "mobilebugreports_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "mobilefeedstates" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "org_id" VARCHAR(24) NOT NULL,
    "attentionSeenAt" TIMESTAMPTZ(3),
    "activitySeenAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mobilefeedstates_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "recipient" VARCHAR(24) NOT NULL,
    "sender" VARCHAR(24),
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT DEFAULT '',
    "link" TEXT DEFAULT '',
    "referenceModel" TEXT,
    "reference" VARCHAR(24),
    "metadata" JSONB DEFAULT '{}',
    "isRead" BOOLEAN DEFAULT false,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "notifies" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "email" TEXT NOT NULL,
    "isNotified" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifies_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvaccessrequests" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "approval_id" VARCHAR(24),
    "request_code" TEXT,
    "requested_by" VARCHAR(24) NOT NULL,
    "service_id" VARCHAR(24) NOT NULL,
    "environment_id" VARCHAR(24) NOT NULL,
    "scope" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT DEFAULT 'requested',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decision" JSONB,

    CONSTRAINT "nvaccessrequests_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvactions" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "action_code" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT DEFAULT '',
    "subjectType" TEXT DEFAULT 'organization',
    "subject_id" VARCHAR(24),
    "subjectName" TEXT DEFAULT '',
    "steps" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "impact" JSONB DEFAULT '{}',
    "reversible" BOOLEAN DEFAULT false,
    "autoReviewHours" DOUBLE PRECISION DEFAULT 0,
    "executionLevel" TEXT DEFAULT 'approval_required',
    "status" TEXT DEFAULT 'draft',
    "approval_id" VARCHAR(24),
    "requestedBy" TEXT DEFAULT 'kora',
    "requested_by_id" VARCHAR(24),
    "conversation_id" VARCHAR(24),
    "investigation_id" VARCHAR(24),
    "result" JSONB,
    "executedAt" TIMESTAMPTZ(3),
    "revertAt" TIMESTAMPTZ(3),
    "connectedSources" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "executor" JSONB,

    CONSTRAINT "nvactions_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvapikeys" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT DEFAULT 'active',
    "lastUsedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "createdBy" VARCHAR(24),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvapikeys_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvapprovals" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "apr_code" TEXT,
    "type" TEXT DEFAULT 'other',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "entityType" TEXT,
    "entity_id" VARCHAR(24),
    "entityName" TEXT,
    "org_id" VARCHAR(24),
    "requestedBy_id" VARCHAR(24),
    "requesterName" TEXT,
    "source" TEXT DEFAULT 'user',
    "priority" TEXT DEFAULT 'medium',
    "status" TEXT DEFAULT 'pending',
    "dueAt" TIMESTAMPTZ(3),
    "action_id" VARCHAR(24),
    "run_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "risk" JSONB,
    "executor" JSONB,
    "decision" JSONB,
    "execution" JSONB,

    CONSTRAINT "nvapprovals_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvarticles" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "category" TEXT DEFAULT 'general',
    "summary" TEXT,
    "body" TEXT DEFAULT '',
    "status" TEXT DEFAULT 'draft',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "audience" TEXT DEFAULT 'organizations',
    "version" DOUBLE PRECISION DEFAULT 1,
    "versions" JSONB DEFAULT '[]',
    "views" DOUBLE PRECISION DEFAULT 0,
    "helpfulYes" DOUBLE PRECISION DEFAULT 0,
    "helpfulNo" DOUBLE PRECISION DEFAULT 0,
    "author_id" VARCHAR(24),
    "publishedAt" TIMESTAMPTZ(3),
    "aiDrafted" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvarticles_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvassessmentattempts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "assignment_id" VARCHAR(24) NOT NULL,
    "learner_id" VARCHAR(24) NOT NULL,
    "operationId" TEXT NOT NULL,
    "answers" JSONB,
    "score" DOUBLE PRECISION,
    "passed" BOOLEAN,
    "at" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvassessmentattempts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvassets" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "location_id" TEXT,
    "deskContent" BYTEA,
    "org_id" VARCHAR(24),
    "name" TEXT NOT NULL,
    "type" TEXT DEFAULT 'image',
    "folder" TEXT DEFAULT '/',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "collection_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "source" TEXT DEFAULT 'upload',
    "prompt" TEXT,
    "checksum" TEXT,
    "usage" JSONB DEFAULT '[]',
    "versions" JSONB DEFAULT '[]',
    "uploadedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "file" JSONB,

    CONSTRAINT "nvassets_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvaudiences" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "name" TEXT NOT NULL,
    "description" TEXT,
    "filters" JSONB DEFAULT '[]',
    "size" DOUBLE PRECISION DEFAULT 0,
    "history" JSONB DEFAULT '[]',
    "lastComputedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reachability" JSONB,

    CONSTRAINT "nvaudiences_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvaudits" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "actor_id" VARCHAR(24),
    "actorName" TEXT DEFAULT 'System',
    "action" TEXT NOT NULL,
    "category" TEXT DEFAULT 'config',
    "entityType" TEXT DEFAULT '',
    "entityId" VARCHAR(24),
    "entityName" TEXT DEFAULT '',
    "before" JSONB,
    "after" JSONB,
    "meta" JSONB,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvaudits_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvauthsessions" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "refreshTokenHash" TEXT,
    "user_id" VARCHAR(24) NOT NULL,
    "tokenVersion" DOUBLE PRECISION,
    "userAgent" TEXT,
    "createdIp" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvauthsessions_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvautomations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT DEFAULT 'draft',
    "org_id" VARCHAR(24),
    "steps" JSONB DEFAULT '[]',
    "runCount" DOUBLE PRECISION DEFAULT 0,
    "failureCount" DOUBLE PRECISION DEFAULT 0,
    "lastRunAt" TIMESTAMPTZ(3),
    "createdBy" VARCHAR(24),
    "version" DOUBLE PRECISION DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trigger" JSONB,

    CONSTRAINT "nvautomations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvautomationruns" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "event_id" VARCHAR(24),
    "definition" JSONB,
    "definitionVersion" DOUBLE PRECISION,
    "cursor" TEXT,
    "waitingUntil" TIMESTAMPTZ(3),
    "approval_id" VARCHAR(24),
    "automation_id" VARCHAR(24) NOT NULL,
    "status" TEXT DEFAULT 'queued',
    "trigger" JSONB,
    "stepLogs" JSONB DEFAULT '[]',
    "startedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvautomationruns_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvavailabilityrules" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "location_id" TEXT NOT NULL,
    "staff_id" VARCHAR(24) NOT NULL,
    "weekday" DOUBLE PRECISION NOT NULL,
    "startMinute" DOUBLE PRECISION NOT NULL,
    "endMinute" DOUBLE PRECISION NOT NULL,
    "timezone" TEXT NOT NULL,
    "validFrom" TIMESTAMPTZ(3),
    "validTo" TIMESTAMPTZ(3),
    "active" BOOLEAN DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvavailabilityrules_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbankaccounts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "bank" TEXT,
    "kind" TEXT DEFAULT 'operating',
    "currency" TEXT DEFAULT 'EUR',
    "last4" TEXT,
    "balance" DOUBLE PRECISION DEFAULT 0,
    "status" TEXT DEFAULT 'connected',
    "provider" TEXT DEFAULT 'manual',
    "providerRef" TEXT,
    "lastSyncAt" TIMESTAMPTZ(3),
    "isPrimary" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvbankaccounts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbillingchanges" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "actor_id" VARCHAR(24),
    "kind" TEXT NOT NULL,
    "operationId" TEXT,
    "fromPlan" TEXT,
    "toPlan" TEXT,
    "effectiveAt" TIMESTAMPTZ(3),
    "status" TEXT DEFAULT 'preview',
    "preview" JSONB,
    "providerReference" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvbillingchanges_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbillingpolicies" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "overageConsent" BOOLEAN DEFAULT false,
    "overageConsentAt" TIMESTAMPTZ(3),
    "overageConsentBy" VARCHAR(24),
    "onLimit" TEXT DEFAULT 'pause',
    "monthlyCapEur" DOUBLE PRECISION DEFAULT 0,
    "locationCaps" JSONB,
    "addOns" JSONB DEFAULT '[]',
    "minutePackages" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "override" JSONB,

    CONSTRAINT "nvbillingpolicies_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvblogposts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "website_id" VARCHAR(24),
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "excerpt" TEXT,
    "body" TEXT,
    "status" TEXT DEFAULT 'draft',
    "author_id" VARCHAR(24),
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "publishAt" TIMESTAMPTZ(3),
    "publishedAt" TIMESTAMPTZ(3),
    "aiDrafted" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seo" JSONB,

    CONSTRAINT "nvblogposts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbookingattempts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "website_id" VARCHAR(24),
    "operationId" TEXT NOT NULL,
    "service_id" VARCHAR(24) NOT NULL,
    "staff_id" VARCHAR(24) NOT NULL,
    "location_id" TEXT,
    "startsAt" TIMESTAMPTZ(3),
    "endsAt" TIMESTAMPTZ(3),
    "timezone" TEXT,
    "snapshot" JSONB,
    "status" TEXT DEFAULT 'held',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "verifiedAt" TIMESTAMPTZ(3),
    "customer_id" VARCHAR(24),
    "appointment_id" VARCHAR(24),
    "payment_id" VARCHAR(24),
    "request_id" VARCHAR(24),
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contact" JSONB,
    "consent" JSONB,
    "otp" JSONB,

    CONSTRAINT "nvbookingattempts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbrandkits" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN DEFAULT false,
    "logos" JSONB DEFAULT '[]',
    "colors" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "typography" JSONB,
    "voice" JSONB,

    CONSTRAINT "nvbrandkits_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbusinessinvoices" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "location_id" TEXT,
    "org_id" VARCHAR(24) NOT NULL,
    "customer_id" VARCHAR(24) NOT NULL,
    "invoiceNo" TEXT NOT NULL,
    "status" TEXT DEFAULT 'draft',
    "currency" TEXT DEFAULT 'EUR',
    "lines" JSONB DEFAULT '[]',
    "total" DOUBLE PRECISION,
    "tax" DOUBLE PRECISION,
    "issuedAt" TIMESTAMPTZ(3),
    "dueAt" TIMESTAMPTZ(3),
    "originalInvoice_id" VARCHAR(24),
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvbusinessinvoices_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbusinessknowledges" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "block" TEXT NOT NULL,
    "topic" TEXT DEFAULT 'Company Profile',
    "sourceType" TEXT DEFAULT 'manual',
    "sourceUrl" TEXT DEFAULT '',
    "fileName" TEXT DEFAULT '',
    "fileBytes" DOUBLE PRECISION,
    "visibility" TEXT DEFAULT 'assistant',
    "status" TEXT DEFAULT 'active',
    "revision" DOUBLE PRECISION DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvbusinessknowledges_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbusinesspayments" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "customer_id" VARCHAR(24),
    "invoice_id" VARCHAR(24),
    "appointment_id" VARCHAR(24),
    "operationId" TEXT,
    "amount" DOUBLE PRECISION,
    "currency" TEXT,
    "status" TEXT DEFAULT 'requires_action',
    "provider" TEXT,
    "providerReference" TEXT,
    "verifiedAt" TIMESTAMPTZ(3),
    "refundOf" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cashEvidence" JSONB,

    CONSTRAINT "nvbusinesspayments_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbusinessrequests" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT,
    "subjectType" TEXT,
    "subject_id" VARCHAR(24),
    "requestedBy" VARCHAR(24),
    "status" TEXT DEFAULT 'pending',
    "proposal" JSONB,
    "expiresAt" TIMESTAMPTZ(3),
    "result" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decision" JSONB,

    CONSTRAINT "nvbusinessrequests_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbusinesssupporters" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "channel" TEXT NOT NULL,
    "revision" DOUBLE PRECISION DEFAULT 1,
    "draft" JSONB NOT NULL,
    "published" JSONB,
    "publishedAt" TIMESTAMPTZ(3),
    "publishedBy" VARCHAR(24),
    "updatedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvbusinesssupporters_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvbusinesstasks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "operationId" TEXT,
    "location_id" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "assignee_id" VARCHAR(24),
    "sharedDesk" BOOLEAN DEFAULT false,
    "claimedBy" VARCHAR(24),
    "status" TEXT DEFAULT 'open',
    "dueAt" TIMESTAMPTZ(3),
    "source" TEXT DEFAULT 'manual',
    "links" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdBy" VARCHAR(24),
    "history" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvbusinesstasks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcalendarevents" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "title" TEXT NOT NULL,
    "cancelledAt" TIMESTAMPTZ(3),
    "description" TEXT DEFAULT '',
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "location" TEXT DEFAULT '',
    "kind" TEXT DEFAULT 'meeting',
    "visibility" TEXT DEFAULT 'team',
    "owner_id" VARCHAR(24) NOT NULL,
    "attendees" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "meetingUrl" TEXT DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvcalendarevents_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcampaigns" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "camp_code" TEXT,
    "name" TEXT NOT NULL,
    "objective" TEXT DEFAULT 'leads',
    "status" TEXT DEFAULT 'draft',
    "channels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "audience_id" VARCHAR(24),
    "content" JSONB DEFAULT '[]',
    "requests" JSONB DEFAULT '[]',
    "approval_id" VARCHAR(24),
    "owner_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "budget" JSONB,
    "schedule" JSONB,
    "performance" JSONB,

    CONSTRAINT "nvcampaigns_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcandidates" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "job_id" VARCHAR(24) NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "stage" TEXT DEFAULT 'applied',
    "score" DOUBLE PRECISION DEFAULT 0,
    "source" TEXT,
    "notes" JSONB DEFAULT '[]',
    "interviews" JSONB DEFAULT '[]',
    "aiSummary" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resume" JSONB,

    CONSTRAINT "nvcandidates_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcases" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "user_id" VARCHAR(24),
    "conversation_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "priority" TEXT DEFAULT 'medium',
    "waitingReason" TEXT,
    "nextActionAt" TIMESTAMPTZ(3),
    "incident_id" VARCHAR(24),
    "case_code" TEXT,
    "title" TEXT NOT NULL,
    "status" TEXT DEFAULT 'new',
    "investigation_id" VARCHAR(24),
    "subjectName" TEXT,
    "summary" TEXT,
    "evidence" JSONB DEFAULT '[]',
    "actions" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "owner_id" VARCHAR(24),
    "closedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sla" JSONB,
    "resolution" JSONB,

    CONSTRAINT "nvcases_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcertificates" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "learner_id" VARCHAR(24) NOT NULL,
    "assignment_id" VARCHAR(24) NOT NULL,
    "courseKey" TEXT,
    "courseVersion" DOUBLE PRECISION,
    "issuedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "revokedBy" VARCHAR(24),
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvcertificates_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvchangedrafts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "service_id" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "repo" TEXT,
    "branch" TEXT,
    "purpose" TEXT,
    "files" JSONB DEFAULT '[]',
    "revision" DOUBLE PRECISION DEFAULT 1,
    "status" TEXT DEFAULT 'draft',
    "checks" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "review" JSONB,
    "preview" JSONB,

    CONSTRAINT "nvchangedrafts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvchannelconversations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "channel" TEXT NOT NULL,
    "provider" TEXT,
    "externalId" TEXT,
    "customer_id" VARCHAR(24),
    "status" TEXT DEFAULT 'active',
    "flagged" BOOLEAN DEFAULT false,
    "owner_id" VARCHAR(24),
    "messages" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handover" JSONB,

    CONSTRAINT "nvchannelconversations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcodereviews" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "title" TEXT NOT NULL,
    "repo" TEXT,
    "branch" TEXT,
    "pr" TEXT,
    "author" TEXT,
    "status" TEXT DEFAULT 'pending',
    "checks" JSONB DEFAULT '[]',
    "findings" JSONB DEFAULT '[]',
    "aiSummary" TEXT,
    "readyToDeploy" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tests" JSONB,

    CONSTRAINT "nvcodereviews_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcollections" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "name" TEXT NOT NULL,
    "description" TEXT,
    "assets" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "visibility" TEXT DEFAULT 'team',
    "members" JSONB DEFAULT '[]',
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvcollections_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcommissionrules" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "rule_code" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT DEFAULT '',
    "status" TEXT DEFAULT 'draft',
    "model" TEXT DEFAULT 'tiered',
    "basis" TEXT DEFAULT 'first_year_net',
    "flatRate" DOUBLE PRECISION DEFAULT 0,
    "tiers" JSONB DEFAULT '[]',
    "rollingWindowDays" DOUBLE PRECISION DEFAULT 90,
    "clawbackDays" DOUBLE PRECISION DEFAULT 90,
    "excludes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "eligibility" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "settlement" TEXT DEFAULT 'monthly',
    "effectiveFrom" TIMESTAMPTZ(3),
    "version" DOUBLE PRECISION DEFAULT 1,
    "versions" JSONB DEFAULT '[]',
    "assignments" JSONB DEFAULT '[]',
    "exceptions" JSONB DEFAULT '[]',
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvcommissionrules_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcontentgaps" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "query" TEXT NOT NULL,
    "count" DOUBLE PRECISION DEFAULT 1,
    "status" TEXT DEFAULT 'open',
    "article_id" VARCHAR(24),
    "lastSeenAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT DEFAULT 'kora',
    "category" TEXT DEFAULT '',
    "impact" TEXT DEFAULT 'medium',
    "triage" TEXT DEFAULT 'new',
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvcontentgaps_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcontracts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "contract_code" TEXT,
    "org_id" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT DEFAULT 'order_form',
    "status" TEXT DEFAULT 'draft',
    "signedBy" TEXT,
    "signedAt" TIMESTAMPTZ(3),
    "startDate" TIMESTAMPTZ(3),
    "endDate" TIMESTAMPTZ(3),
    "autoRenew" BOOLEAN DEFAULT true,
    "annualValue" DOUBLE PRECISION DEFAULT 0,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "file" JSONB,

    CONSTRAINT "nvcontracts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvconversations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "conv_code" TEXT,
    "title" TEXT DEFAULT 'New chat',
    "kind" TEXT DEFAULT 'chat',
    "status" TEXT DEFAULT 'active',
    "owner_id" VARCHAR(24),
    "folder_id" VARCHAR(24),
    "investigation_id" VARCHAR(24),
    "action_id" VARCHAR(24),
    "messages" JSONB DEFAULT '[]',
    "connectedSources" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sharedWith" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "pinned" BOOLEAN DEFAULT false,
    "lastMessageAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvconversations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcourseversions" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "courseKey" TEXT NOT NULL,
    "version" DOUBLE PRECISION NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "audience" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT DEFAULT 'draft',
    "lessons" JSONB DEFAULT '[]',
    "quiz" JSONB DEFAULT '[]',
    "passPercent" DOUBLE PRECISION DEFAULT 80,
    "maxAttempts" DOUBLE PRECISION DEFAULT 3,
    "certificateDays" DOUBLE PRECISION,
    "owner_id" VARCHAR(24),
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvcourseversions_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcreditrequests" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "code" TEXT,
    "kind" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT DEFAULT 'EUR',
    "reason" TEXT NOT NULL,
    "case_id" VARCHAR(24),
    "customerName" TEXT,
    "requested_by" VARCHAR(24),
    "status" TEXT DEFAULT 'pending',
    "decided_by" VARCHAR(24),
    "decidedAt" TIMESTAMPTZ(3),
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvcreditrequests_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcustomerdocs" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "customer_id" VARCHAR(24) NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT DEFAULT 'other',
    "status" TEXT DEFAULT 'uploaded',
    "signedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "description" TEXT,
    "sampleContent" TEXT,
    "uploadedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "file" JSONB,

    CONSTRAINT "nvcustomerdocs_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcustomergroups" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "name" TEXT NOT NULL,
    "customer_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "description" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvcustomergroups_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcustomerknowledges" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "status" TEXT DEFAULT 'draft',
    "version" DOUBLE PRECISION DEFAULT 1,
    "verifiedBy" VARCHAR(24),
    "verifiedAt" TIMESTAMPTZ(3),
    "channels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvcustomerknowledges_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvcustomernotes" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "customer_id" VARCHAR(24) NOT NULL,
    "author_id" VARCHAR(24),
    "authorName" TEXT,
    "text" TEXT NOT NULL,
    "title" TEXT DEFAULT '',
    "category" TEXT DEFAULT 'internal',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pinned" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvcustomernotes_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvdeliveryrequests" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "approval_id" VARCHAR(24),
    "request_code" TEXT,
    "requested_by" VARCHAR(24) NOT NULL,
    "service_id" VARCHAR(24) NOT NULL,
    "environment_id" VARCHAR(24) NOT NULL,
    "change_id" VARCHAR(24),
    "release_id" VARCHAR(24),
    "revision" DOUBLE PRECISION,
    "artifact" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "rollbackPlan" TEXT NOT NULL,
    "status" TEXT DEFAULT 'pending_approval',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvdeliveryrequests_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvdepartments" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "description" TEXT,
    "lead_id" VARCHAR(24),
    "parent_id" VARCHAR(24),
    "budget" DOUBLE PRECISION DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvdepartments_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvdeployments" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "service_id" VARCHAR(24),
    "deploy_code" TEXT,
    "release_id" VARCHAR(24),
    "environment_id" VARCHAR(24),
    "version" TEXT,
    "status" TEXT DEFAULT 'queued',
    "trigger" TEXT DEFAULT 'manual',
    "commit" TEXT,
    "steps" JSONB DEFAULT '[]',
    "checks" JSONB DEFAULT '[]',
    "log" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "deployedBy" VARCHAR(24),
    "startedAt" TIMESTAMPTZ(3),
    "finishedAt" TIMESTAMPTZ(3),
    "rollbackOf" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvdeployments_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvdeskshifts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "lockedAt" TIMESTAMPTZ(3),
    "org_id" VARCHAR(24) NOT NULL,
    "location_id" TEXT NOT NULL,
    "operator_id" VARCHAR(24) NOT NULL,
    "deviceId" TEXT NOT NULL,
    "status" TEXT DEFAULT 'active',
    "startedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ(3),
    "handover" JSONB,
    "acceptedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvdeskshifts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvdeveloperarticlefeedbacks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "article_id" VARCHAR(24) NOT NULL,
    "helpful" BOOLEAN,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvdeveloperarticlefeedbacks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvdevelopercoachings" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "lead_id" VARCHAR(24) NOT NULL,
    "member_id" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "note" TEXT,
    "dueAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvdevelopercoachings_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvdeveloperhelprequests" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT,
    "description" TEXT,
    "status" TEXT DEFAULT 'open',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvdeveloperhelprequests_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvdiagnosticruns" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "code" TEXT,
    "check" TEXT NOT NULL,
    "target" TEXT,
    "case_id" VARCHAR(24),
    "owner_id" VARCHAR(24),
    "status" TEXT DEFAULT 'passed',
    "result" TEXT,
    "findings" JSONB DEFAULT '[]',
    "metrics" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvdiagnosticruns_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvdomains" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "website_id" VARCHAR(24),
    "domain" TEXT NOT NULL,
    "status" TEXT DEFAULT 'pending',
    "verificationToken" TEXT,
    "dnsRecords" JSONB DEFAULT '[]',
    "verifiedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ssl" JSONB,

    CONSTRAINT "nvdomains_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvdomainevents" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "operationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "subjectType" TEXT,
    "subject_id" VARCHAR(24),
    "context" JSONB,
    "status" TEXT DEFAULT 'pending',
    "leaseUntil" TIMESTAMPTZ(3),
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvdomainevents_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvemailcampaigns" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "name" TEXT NOT NULL,
    "kind" TEXT DEFAULT 'newsletter',
    "subject" TEXT,
    "preheader" TEXT,
    "fromName" TEXT,
    "audience_id" VARCHAR(24),
    "html" TEXT,
    "status" TEXT DEFAULT 'draft',
    "scheduledAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "campaign_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stats" JSONB,

    CONSTRAINT "nvemailcampaigns_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvenvironments" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "service_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "owner_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "name" TEXT NOT NULL,
    "slug" TEXT,
    "region" TEXT,
    "url" TEXT,
    "status" TEXT DEFAULT 'healthy',
    "currentRelease_id" VARCHAR(24),
    "protected" BOOLEAN DEFAULT false,
    "variables" JSONB DEFAULT '[]',
    "config" JSONB DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvenvironments_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvescalations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "esc_code" TEXT,
    "title" TEXT NOT NULL,
    "org_id" VARCHAR(24),
    "conversation_id" VARCHAR(24),
    "state" TEXT DEFAULT 'escalated',
    "targetTeam" TEXT DEFAULT 'finance',
    "priority" TEXT DEFAULT 'high',
    "supportOwner_id" VARCHAR(24),
    "targetOwner_id" VARCHAR(24),
    "decisionDueAt" TIMESTAMPTZ(3),
    "summary" TEXT,
    "evidence" JSONB DEFAULT '[]',
    "timeline" JSONB DEFAULT '[]',
    "approval_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestedDecision" JSONB,
    "decision" JSONB,

    CONSTRAINT "nvescalations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvexpenses" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "deskVisible" BOOLEAN DEFAULT false,
    "org_id" VARCHAR(24),
    "location_id" TEXT,
    "expense_code" TEXT,
    "vendor" TEXT NOT NULL,
    "category" TEXT DEFAULT 'other',
    "amount" DOUBLE PRECISION NOT NULL,
    "vat" DOUBLE PRECISION DEFAULT 0,
    "currency" TEXT DEFAULT 'EUR',
    "date" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT DEFAULT 'draft',
    "transaction_id" VARCHAR(24),
    "approvedBy" VARCHAR(24),
    "createdBy" VARCHAR(24),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recurring" JSONB,
    "receipt" JSONB,

    CONSTRAINT "nvexpenses_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvfinanceperiods" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "period" TEXT NOT NULL,
    "status" TEXT DEFAULT 'open',
    "checklist" JSONB DEFAULT '[]',
    "snapshot" JSONB DEFAULT '{}',
    "closedBy" VARCHAR(24),
    "closedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvfinanceperiods_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvfolders" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "archivedAt" TIMESTAMPTZ(3),
    "name" TEXT NOT NULL,
    "description" TEXT DEFAULT '',
    "color" TEXT DEFAULT '',
    "owner_id" VARCHAR(24),
    "pinned" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvfolders_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvincidents" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "inc_code" TEXT,
    "title" TEXT NOT NULL,
    "severity" TEXT DEFAULT 'medium',
    "status" TEXT DEFAULT 'detected',
    "services" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "org_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "commander_id" VARCHAR(24),
    "impact" TEXT,
    "rootCause" TEXT,
    "timeline" JSONB DEFAULT '[]',
    "startedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),
    "trace_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postmortem" JSONB,

    CONSTRAINT "nvincidents_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvintegrations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "provider" TEXT NOT NULL,
    "name" TEXT,
    "category" TEXT DEFAULT 'other',
    "status" TEXT DEFAULT 'disconnected',
    "region" TEXT,
    "config" JSONB DEFAULT '{}',
    "secretRef" TEXT,
    "connectedAt" TIMESTAMPTZ(3),
    "lastSyncAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "health" JSONB,
    "failover" JSONB,

    CONSTRAINT "nvintegrations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvinvestigations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "inv_code" TEXT,
    "title" TEXT NOT NULL,
    "subjectType" TEXT DEFAULT 'organization',
    "subject_id" VARCHAR(24),
    "subjectName" TEXT DEFAULT '',
    "status" TEXT DEFAULT 'active',
    "summary" TEXT DEFAULT '',
    "findings" JSONB DEFAULT '[]',
    "hypotheses" JSONB DEFAULT '[]',
    "timeline" JSONB DEFAULT '[]',
    "recommendedSteps" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sourcesVerified" DOUBLE PRECISION DEFAULT 0,
    "sourcesTotal" DOUBLE PRECISION DEFAULT 0,
    "conversation_id" VARCHAR(24),
    "case_id" VARCHAR(24),
    "owner_id" VARCHAR(24),
    "watchers" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvinvestigations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvinvoices" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "invoice_no" TEXT,
    "org_id" VARCHAR(24),
    "partner_id" VARCHAR(24),
    "status" TEXT DEFAULT 'open',
    "currency" TEXT DEFAULT 'eur',
    "lines" JSONB DEFAULT '[]',
    "subtotal" DOUBLE PRECISION DEFAULT 0,
    "taxRate" DOUBLE PRECISION DEFAULT 19,
    "tax" DOUBLE PRECISION DEFAULT 0,
    "total" DOUBLE PRECISION DEFAULT 0,
    "issuedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "dueAt" TIMESTAMPTZ(3),
    "paidAt" TIMESTAMPTZ(3),
    "stripeInvoiceId" TEXT,
    "stripePaymentIntentId" TEXT,
    "period" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paymentMethod" JSONB,

    CONSTRAINT "nvinvoices_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvjobopenings" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "title" TEXT NOT NULL,
    "department_id" VARCHAR(24),
    "location" TEXT,
    "employmentType" TEXT,
    "status" TEXT DEFAULT 'open',
    "hiringManager_id" VARCHAR(24),
    "description" TEXT,
    "requirements" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "openedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvjobopenings_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvknowledges" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "domain" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT DEFAULT '',
    "entities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "topic" TEXT DEFAULT '',
    "source_id" VARCHAR(24),
    "sourceType" TEXT DEFAULT 'manual',
    "status" TEXT DEFAULT 'live',
    "confidence" DOUBLE PRECISION DEFAULT 1,
    "addedBy" VARCHAR(24),
    "reviewedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvknowledges_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvknowledgesources" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "type" TEXT DEFAULT 'file',
    "sourceUrl" TEXT DEFAULT '',
    "domain" TEXT DEFAULT 'organizations',
    "status" TEXT DEFAULT 'pending',
    "itemCount" DOUBLE PRECISION DEFAULT 0,
    "lastSyncAt" TIMESTAMPTZ(3),
    "error" TEXT,
    "addedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "file" JSONB,

    CONSTRAINT "nvknowledgesources_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvleadactivities" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "lead_id" VARCHAR(24) NOT NULL,
    "type" TEXT DEFAULT 'note',
    "text" TEXT,
    "actor_id" VARCHAR(24),
    "actorName" TEXT,
    "meta" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvleadactivities_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvleadoffers" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "title" TEXT,
    "amount" DOUBLE PRECISION,
    "version" DOUBLE PRECISION DEFAULT 1,
    "previous_id" VARCHAR(24),
    "revisionReason" TEXT,
    "approval_id" VARCHAR(24),
    "sendOperationId" TEXT,
    "deliveryState" TEXT,
    "deliveryReference" TEXT,
    "deliveryRecipient" TEXT,
    "lead_id" VARCHAR(24) NOT NULL,
    "plan_id" VARCHAR(24),
    "planName" TEXT,
    "billingCycle" TEXT DEFAULT 'annual',
    "price" DOUBLE PRECISION,
    "discountPct" DOUBLE PRECISION DEFAULT 0,
    "status" TEXT DEFAULT 'draft',
    "sentAt" TIMESTAMPTZ(3),
    "validUntil" TIMESTAMPTZ(3),
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvleadoffers_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvlearningassignments" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "learner_id" VARCHAR(24) NOT NULL,
    "course_id" VARCHAR(24) NOT NULL,
    "assignedBy" VARCHAR(24),
    "required" BOOLEAN DEFAULT false,
    "dueAt" TIMESTAMPTZ(3),
    "state" TEXT DEFAULT 'not_started',
    "completedLessons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastLesson" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "attempts" DOUBLE PRECISION DEFAULT 0,
    "certificate_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvlearningassignments_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvliveevents" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "kind" TEXT DEFAULT 'ai',
    "text" TEXT NOT NULL,
    "org_id" VARCHAR(24),
    "orgName" TEXT,
    "channel" TEXT,
    "status" TEXT DEFAULT 'completed',
    "meta" JSONB,
    "at" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ref" JSONB,

    CONSTRAINT "nvliveevents_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvlivesessions" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "session_code" TEXT,
    "org_id" VARCHAR(24),
    "location_id" VARCHAR(24),
    "channel" TEXT NOT NULL,
    "topic" TEXT DEFAULT '',
    "intent" TEXT DEFAULT '',
    "aiNotes" TEXT DEFAULT '',
    "status" TEXT DEFAULT 'active',
    "handledBy" TEXT DEFAULT 'kora',
    "agent_id" VARCHAR(24),
    "startedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ(3),
    "durationSec" DOUBLE PRECISION DEFAULT 0,
    "transcript" JSONB DEFAULT '[]',
    "sentiment" TEXT DEFAULT 'neutral',
    "outcome" TEXT DEFAULT '',
    "flagged" BOOLEAN DEFAULT false,
    "incident_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contact" JSONB,
    "provider" JSONB,
    "intervention" JSONB,

    CONSTRAINT "nvlivesessions_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvmemberships" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "org_id" VARCHAR(24) NOT NULL,
    "role" TEXT DEFAULT 'employee',
    "status" TEXT DEFAULT 'invited',
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "locationIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expiresAt" TIMESTAMPTZ(3),
    "invitedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvmemberships_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvofficedocs" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "location_id" TEXT,
    "deskVisible" BOOLEAN DEFAULT false,
    "org_id" VARCHAR(24),
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" JSONB DEFAULT '{}',
    "folder" TEXT DEFAULT '/',
    "status" TEXT DEFAULT 'draft',
    "sharedWith" JSONB DEFAULT '[]',
    "versions" JSONB DEFAULT '[]',
    "owner_id" VARCHAR(24),
    "lastEditedBy" VARCHAR(24),
    "generatedByKora" BOOLEAN DEFAULT false,
    "importedFrom" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvofficedocs_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvonboardings" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "member_id" VARCHAR(24) NOT NULL,
    "kind" TEXT DEFAULT 'onboarding',
    "status" TEXT DEFAULT 'in_progress',
    "progress" DOUBLE PRECISION DEFAULT 0,
    "tasks" JSONB DEFAULT '[]',
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvonboardings_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvorgactivities" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "type" TEXT DEFAULT 'system',
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "actor_id" VARCHAR(24),
    "actorName" TEXT,
    "meta" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvorgactivities_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvorganizations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_code" TEXT,
    "commercialKey" TEXT,
    "name" TEXT NOT NULL,
    "legalName" TEXT DEFAULT '',
    "status" TEXT DEFAULT 'onboarding',
    "owner_id" VARCHAR(24),
    "industry" TEXT DEFAULT '',
    "country" TEXT DEFAULT '',
    "region" TEXT DEFAULT '',
    "locations" JSONB DEFAULT '[]',
    "contacts" JSONB DEFAULT '[]',
    "plan_id" VARCHAR(24),
    "planSlug" TEXT DEFAULT '',
    "billingCycle" TEXT DEFAULT 'monthly',
    "mrr" DOUBLE PRECISION DEFAULT 0,
    "annualValue" DOUBLE PRECISION DEFAULT 0,
    "currency" TEXT DEFAULT 'eur',
    "billingStatus" TEXT DEFAULT 'none',
    "renewalDate" TIMESTAMPTZ(3),
    "autoRenew" BOOLEAN DEFAULT true,
    "trialEndsAt" TIMESTAMPTZ(3),
    "referredByPartner_id" VARCHAR(24),
    "aiAgents" JSONB DEFAULT '[]',
    "integrations" JSONB DEFAULT '[]',
    "members" JSONB DEFAULT '[]',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT DEFAULT '',
    "lastActiveAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legal" JSONB,
    "onboarding" JSONB,
    "health" JSONB,
    "suspension" JSONB,

    CONSTRAINT "nvorganizations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvoutboxes" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "operationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB,
    "status" TEXT DEFAULT 'queued',
    "attempts" DOUBLE PRECISION DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMPTZ(3),
    "providerReference" TEXT,
    "error" TEXT,
    "createdBy" VARCHAR(24),
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvoutboxes_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvpartnerportfolios" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "partner_id" VARCHAR(24),
    "partnerName" TEXT,
    "partnerRole" TEXT DEFAULT 'Growth Partner',
    "lead_id" VARCHAR(24),
    "primary_id" VARCHAR(24),
    "secondary_id" VARCHAR(24),
    "customers" DOUBLE PRECISION DEFAULT 0,
    "capacity" DOUBLE PRECISION DEFAULT 35,
    "bonusPerCustomer" DOUBLE PRECISION DEFAULT 5,
    "routing" TEXT DEFAULT 'Primary supporter first',
    "fallback" TEXT DEFAULT 'Support Team Queue',
    "status" TEXT DEFAULT 'healthy',
    "history" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvpartnerportfolios_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvpayouts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "payout_code" TEXT,
    "partner_id" VARCHAR(24) NOT NULL,
    "stripeDestinationAccount" TEXT,
    "stripeTransferId" TEXT,
    "rule_id" VARCHAR(24),
    "period" TEXT NOT NULL,
    "lines" JSONB DEFAULT '[]',
    "gross" DOUBLE PRECISION DEFAULT 0,
    "clawbacks" DOUBLE PRECISION DEFAULT 0,
    "net" DOUBLE PRECISION DEFAULT 0,
    "currency" TEXT DEFAULT 'eur',
    "status" TEXT DEFAULT 'draft',
    "scheduledFor" TIMESTAMPTZ(3),
    "approval_id" VARCHAR(24),
    "approvedBy" VARCHAR(24),
    "releasedAt" TIMESTAMPTZ(3),
    "transaction_id" VARCHAR(24),
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvpayouts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvpeopleassignments" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "actor_id" VARCHAR(24) NOT NULL,
    "entityType" TEXT NOT NULL,
    "entity_id" VARCHAR(24) NOT NULL,
    "purposes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "grantedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvpeopleassignments_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvpeoplecoachings" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "member_id" VARCHAR(24) NOT NULL,
    "goal" TEXT NOT NULL,
    "evidenceRef" TEXT,
    "dueAt" TIMESTAMPTZ(3),
    "status" TEXT DEFAULT 'open',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvpeoplecoachings_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvpeoplecoverages" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "name" TEXT NOT NULL,
    "primary_id" VARCHAR(24) NOT NULL,
    "backup_id" VARCHAR(24),
    "startsAt" TIMESTAMPTZ(3),
    "endsAt" TIMESTAMPTZ(3),
    "notes" TEXT,
    "revision" DOUBLE PRECISION DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvpeoplecoverages_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvpeoplehelpfeedbacks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "article_id" VARCHAR(24) NOT NULL,
    "helpful" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvpeoplehelpfeedbacks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvpeoplerequests" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "request_code" TEXT,
    "owner_id" VARCHAR(24) NOT NULL,
    "member_id" VARCHAR(24),
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT DEFAULT 'other',
    "status" TEXT DEFAULT 'pending',
    "approval_id" VARCHAR(24),
    "purpose" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvpeoplerequests_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvperformancereviews" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "member_id" VARCHAR(24) NOT NULL,
    "reviewer_id" VARCHAR(24),
    "period" TEXT NOT NULL,
    "rating" DOUBLE PRECISION DEFAULT 0,
    "goals" JSONB DEFAULT '[]',
    "strengths" TEXT,
    "improvements" TEXT,
    "feedback" JSONB DEFAULT '[]',
    "status" TEXT DEFAULT 'draft',
    "submittedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvperformancereviews_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvpersonalmemories" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT,
    "category" TEXT DEFAULT 'Working Style',
    "source" TEXT,
    "status" TEXT DEFAULT 'confirmed',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvpersonalmemories_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvplanversions" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "slug" TEXT NOT NULL,
    "version" DOUBLE PRECISION NOT NULL,
    "price" DOUBLE PRECISION,
    "currency" TEXT,
    "features" JSONB,
    "limits" JSONB,
    "isCustom" BOOLEAN,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvplanversions_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvportalchallenges" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "customer_id" VARCHAR(24) NOT NULL,
    "hash" TEXT,
    "expiresAt" TIMESTAMPTZ(3),
    "attempts" DOUBLE PRECISION DEFAULT 0,
    "usedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvportalchallenges_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvprivacyrequests" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "request_code" TEXT,
    "kind" TEXT NOT NULL,
    "subjectType" TEXT DEFAULT 'customer',
    "subjectRef" TEXT,
    "subjectName" TEXT,
    "org_id" VARCHAR(24),
    "status" TEXT DEFAULT 'received',
    "dueAt" TIMESTAMPTZ(3),
    "handledBy" VARCHAR(24),
    "completedAt" TIMESTAMPTZ(3),
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvprivacyrequests_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvproducts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "variants" JSONB DEFAULT '[]',
    "price" DOUBLE PRECISION DEFAULT 0,
    "currency" TEXT DEFAULT 'EUR',
    "media_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "published" BOOLEAN DEFAULT false,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvproducts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvproviderevents" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "org_id" VARCHAR(24),
    "kind" TEXT,
    "status" TEXT DEFAULT 'processing',
    "processedAt" TIMESTAMPTZ(3),
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvproviderevents_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvpurchaseorders" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "supplier_id" VARCHAR(24) NOT NULL,
    "location_id" TEXT,
    "status" TEXT DEFAULT 'draft',
    "lines" JSONB DEFAULT '[]',
    "approval_id" VARCHAR(24),
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvpurchaseorders_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvqualityreviews" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "conversation_id" VARCHAR(24) NOT NULL,
    "agent_id" VARCHAR(24),
    "reviewer_id" VARCHAR(24),
    "total" DOUBLE PRECISION,
    "notes" TEXT,
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source" TEXT DEFAULT 'manual',
    "status" TEXT DEFAULT 'reviewed',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "scores" JSONB,

    CONSTRAINT "nvqualityreviews_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvqueues" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "slug" TEXT,
    "description" TEXT,
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rules" JSONB DEFAULT '[]',
    "members" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "priorityBoost" DOUBLE PRECISION DEFAULT 0,
    "active" BOOLEAN DEFAULT true,
    "strategy" TEXT DEFAULT 'least_busy',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sla" JSONB,

    CONSTRAINT "nvqueues_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvqueueitems" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "queue_id" VARCHAR(24) NOT NULL,
    "case_id" VARCHAR(24),
    "conversation_id" VARCHAR(24),
    "org_id" VARCHAR(24),
    "status" TEXT DEFAULT 'waiting',
    "owner_id" VARCHAR(24),
    "offeredTo" VARCHAR(24),
    "slaDueAt" TIMESTAMPTZ(3),
    "history" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvqueueitems_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvredirects" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "website_id" VARCHAR(24),
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "code" DOUBLE PRECISION DEFAULT 301,
    "hits" DOUBLE PRECISION DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvredirects_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvrefunds" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "refund_code" TEXT,
    "invoice_id" VARCHAR(24),
    "org_id" VARCHAR(24),
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT DEFAULT 'EUR',
    "reason" TEXT,
    "kind" TEXT DEFAULT 'refund',
    "status" TEXT DEFAULT 'requested',
    "approval_id" VARCHAR(24),
    "requestedBy" VARCHAR(24),
    "releasedAt" TIMESTAMPTZ(3),
    "stripeRefundId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvrefunds_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvreleases" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "service_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "version" TEXT NOT NULL,
    "title" TEXT,
    "notes" TEXT,
    "status" TEXT DEFAULT 'draft',
    "changes" JSONB DEFAULT '[]',
    "commit" TEXT,
    "createdBy" VARCHAR(24),
    "releasedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvreleases_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvreservationblocks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "staff_id" VARCHAR(24) NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "attempt_id" VARCHAR(24) NOT NULL,
    "appointment_id" VARCHAR(24),
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvreservationblocks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvroles" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "slug" TEXT,
    "description" TEXT,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isSystem" BOOLEAN DEFAULT false,
    "level" DOUBLE PRECISION DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvroles_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsalesaccruals" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "partner_id" VARCHAR(24) NOT NULL,
    "lead_id" VARCHAR(24),
    "org_id" VARCHAR(24),
    "sourceEvent" TEXT NOT NULL,
    "rule_id" VARCHAR(24),
    "ruleVersion" DOUBLE PRECISION,
    "basis" DOUBLE PRECISION,
    "rate" DOUBLE PRECISION,
    "amount" DOUBLE PRECISION,
    "currency" TEXT DEFAULT 'EUR',
    "status" TEXT DEFAULT 'estimated',
    "payout_id" VARCHAR(24),
    "evidence" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvsalesaccruals_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsalespreferences" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "preferences" JSONB DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvsalespreferences_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsalesrequests" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "reference" TEXT,
    "status" TEXT DEFAULT 'open',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvsalesrequests_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvservices" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "name" TEXT NOT NULL,
    "slug" TEXT,
    "kind" TEXT DEFAULT 'api',
    "provider" TEXT,
    "region" TEXT DEFAULT 'eu-west',
    "status" TEXT DEFAULT 'unknown',
    "latencyMs" DOUBLE PRECISION DEFAULT 0,
    "errorRate" DOUBLE PRECISION DEFAULT 0,
    "uptime30d" DOUBLE PRECISION DEFAULT 100,
    "version" TEXT,
    "dependencies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastCheckAt" TIMESTAMPTZ(3),
    "samples" JSONB DEFAULT '[]',
    "owner" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "slo" JSONB,
    "failover" JSONB,

    CONSTRAINT "nvservices_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvserviceownerships" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "service_id" VARCHAR(24) NOT NULL,
    "lead_id" VARCHAR(24),
    "primary_id" VARCHAR(24),
    "secondary_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "onCallHours" DOUBLE PRECISION DEFAULT 0,
    "capacity" DOUBLE PRECISION DEFAULT 100,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvserviceownerships_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsettings" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "key" TEXT DEFAULT 'global',
    "advanced" JSONB DEFAULT '{"featureFlags":[],"resourceLimits":{}}',
    "lastUpdatedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "general" JSONB,
    "company" JSONB,
    "branding" JSONB,
    "security" JSONB,
    "notifications" JSONB,
    "kora" JSONB,
    "data" JSONB,

    CONSTRAINT "nvsettings_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsiteorders" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "order_code" TEXT,
    "website_id" VARCHAR(24),
    "items" JSONB DEFAULT '[]',
    "total" DOUBLE PRECISION DEFAULT 0,
    "currency" TEXT DEFAULT 'EUR',
    "status" TEXT DEFAULT 'new',
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "customer" JSONB,

    CONSTRAINT "nvsiteorders_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsitepages" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "website_id" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" TEXT DEFAULT 'draft',
    "kind" TEXT DEFAULT 'page',
    "html" TEXT DEFAULT '',
    "css" TEXT DEFAULT '',
    "blocks" JSONB DEFAULT '[]',
    "navOrder" DOUBLE PRECISION DEFAULT 0,
    "showInNav" BOOLEAN DEFAULT true,
    "versions" JSONB DEFAULT '[]',
    "generatedByKora" BOOLEAN DEFAULT false,
    "prompt" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seo" JSONB,

    CONSTRAINT "nvsitepages_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsiteproducts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "website_id" VARCHAR(24),
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "description" TEXT,
    "price" DOUBLE PRECISION DEFAULT 0,
    "currency" TEXT DEFAULT 'EUR',
    "stock" DOUBLE PRECISION DEFAULT 0,
    "images" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvsiteproducts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsiteservices" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "website_id" VARCHAR(24),
    "name" TEXT NOT NULL,
    "description" TEXT,
    "durationMin" DOUBLE PRECISION DEFAULT 30,
    "price" DOUBLE PRECISION DEFAULT 0,
    "currency" TEXT DEFAULT 'EUR',
    "active" BOOLEAN DEFAULT true,
    "image" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvsiteservices_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsocialaccounts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "platform" TEXT NOT NULL,
    "handle" TEXT,
    "status" TEXT DEFAULT 'connected',
    "followers" DOUBLE PRECISION DEFAULT 0,
    "connectedAt" TIMESTAMPTZ(3),
    "tokenRef" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvsocialaccounts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsocialposts" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "account_ids" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "content" TEXT NOT NULL,
    "media" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "status" TEXT DEFAULT 'draft',
    "scheduledAt" TIMESTAMPTZ(3),
    "publishedAt" TIMESTAMPTZ(3),
    "campaign_id" VARCHAR(24),
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metrics" JSONB,

    CONSTRAINT "nvsocialposts_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvstocks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "location_id" TEXT NOT NULL,
    "product_id" VARCHAR(24) NOT NULL,
    "variant" TEXT,
    "quantity" DOUBLE PRECISION DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvstocks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvstockmovements" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "operationId" TEXT NOT NULL,
    "product_id" VARCHAR(24) NOT NULL,
    "variant" TEXT,
    "fromLocation" TEXT,
    "toLocation" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actor_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvstockmovements_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvstripeevents" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "eventId" TEXT NOT NULL,
    "type" TEXT,
    "status" TEXT DEFAULT 'processing',
    "leaseUntil" TIMESTAMPTZ(3),
    "error" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvstripeevents_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsuppliers" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvsuppliers_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvsupportconversations" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "conv_code" TEXT,
    "org_id" VARCHAR(24),
    "customerName" TEXT,
    "customerEmail" TEXT,
    "channel" TEXT DEFAULT 'portal',
    "subject" TEXT NOT NULL,
    "category" TEXT DEFAULT 'general',
    "status" TEXT DEFAULT 'open',
    "priority" TEXT DEFAULT 'medium',
    "queue_id" VARCHAR(24),
    "owner_id" VARCHAR(24),
    "messages" JSONB DEFAULT '[]',
    "sentiment" TEXT DEFAULT 'neutral',
    "koraSummary" TEXT,
    "suggestedReply" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "escalation_id" VARCHAR(24),
    "ticket_id" VARCHAR(24),
    "csat" DOUBLE PRECISION,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sla" JSONB,

    CONSTRAINT "nvsupportconversations_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvtasks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "task_code" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT DEFAULT 'todo',
    "private" BOOLEAN DEFAULT false,
    "completionEvidence" TEXT,
    "history" JSONB DEFAULT '[]',
    "priority" TEXT DEFAULT 'medium',
    "assignee_id" VARCHAR(24),
    "assignedBy" VARCHAR(24),
    "dueDate" TIMESTAMPTZ(3),
    "labels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "subtasks" JSONB DEFAULT '[]',
    "links" JSONB DEFAULT '[]',
    "org_id" VARCHAR(24),
    "source" TEXT DEFAULT 'manual',
    "comments" JSONB DEFAULT '[]',
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvtasks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvteammembers" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "member_code" TEXT,
    "user_id" VARCHAR(24),
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "title" TEXT DEFAULT '',
    "department_id" VARCHAR(24),
    "role_id" VARCHAR(24),
    "manager_id" VARCHAR(24),
    "status" TEXT DEFAULT 'active',
    "documents" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "equipment" JSONB DEFAULT '[]',
    "lifecycle" JSONB DEFAULT '[]',
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "avatar" JSONB,
    "employment" JSONB,
    "compensation" JSONB,
    "access" JSONB,

    CONSTRAINT "nvteammembers_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvteamprojects" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "title" TEXT NOT NULL,
    "description" TEXT,
    "lead_id" VARCHAR(24),
    "members" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "services" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "status" TEXT DEFAULT 'new',
    "priority" TEXT DEFAULT 'medium',
    "dueAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvteamprojects_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvtenantaccesses" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "actor_id" VARCHAR(24) NOT NULL,
    "purpose" TEXT NOT NULL,
    "scope" TEXT DEFAULT 'live.read',
    "durationMinutes" DOUBLE PRECISION DEFAULT 30,
    "status" TEXT DEFAULT 'pending',
    "expiresAt" TIMESTAMPTZ(3),
    "approvedBy" VARCHAR(24),
    "approvedAt" TIMESTAMPTZ(3),
    "approval_id" VARCHAR(24),
    "revokedBy" VARCHAR(24),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvtenantaccesses_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvtimecorrections" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "entry_id" VARCHAR(24) NOT NULL,
    "proposedAt" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "status" TEXT DEFAULT 'pending',
    "originalAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decision" JSONB,

    CONSTRAINT "nvtimecorrections_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvtimeentries" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "org_id" VARCHAR(24),
    "operationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "deviceId" TEXT,
    "status" TEXT DEFAULT 'recorded',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvtimeentries_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvtimeoffs" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "member_id" VARCHAR(24) NOT NULL,
    "type" TEXT DEFAULT 'vacation',
    "startDate" TIMESTAMPTZ(3) NOT NULL,
    "endDate" TIMESTAMPTZ(3) NOT NULL,
    "days" DOUBLE PRECISION DEFAULT 1,
    "status" TEXT DEFAULT 'pending',
    "reason" TEXT,
    "decidedBy" VARCHAR(24),
    "decidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvtimeoffs_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvtimestates" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" VARCHAR(24) NOT NULL,
    "status" TEXT DEFAULT 'off',
    "lastOccurredAt" TIMESTAMPTZ(3),
    "revision" DOUBLE PRECISION DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvtimestates_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvtraces" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "trace_id" TEXT NOT NULL,
    "name" TEXT,
    "environment" TEXT DEFAULT 'production',
    "region" TEXT,
    "status" TEXT DEFAULT 'ok',
    "durationMs" DOUBLE PRECISION,
    "slaMs" DOUBLE PRECISION,
    "rootService" TEXT,
    "hostService" TEXT,
    "version" TEXT,
    "org_id" VARCHAR(24),
    "requestId" TEXT,
    "conversationRef" TEXT,
    "spans" JSONB DEFAULT '[]',
    "logs" JSONB DEFAULT '[]',
    "incident_id" VARCHAR(24),
    "startedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvtraces_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvtransactions" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "txn_code" TEXT,
    "account_id" VARCHAR(24),
    "date" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT DEFAULT 'EUR',
    "direction" TEXT DEFAULT 'in',
    "category" TEXT DEFAULT 'uncategorized',
    "counterparty" TEXT,
    "description" TEXT,
    "status" TEXT DEFAULT 'uncategorized',
    "source" TEXT DEFAULT 'manual',
    "invoice_id" VARCHAR(24),
    "expense_id" VARCHAR(24),
    "payout_id" VARCHAR(24),
    "vat" DOUBLE PRECISION DEFAULT 0,
    "externalId" TEXT,
    "aiCategorized" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvtransactions_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvtrendwatches" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "kind" TEXT DEFAULT 'topic',
    "name" TEXT NOT NULL,
    "following" BOOLEAN DEFAULT true,
    "collection" TEXT,
    "signals" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "alerts" JSONB,

    CONSTRAINT "nvtrendwatches_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvusagecounters" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "period" TEXT,
    "metric" TEXT,
    "used" DOUBLE PRECISION DEFAULT 0,
    "cost" DOUBLE PRECISION DEFAULT 0,
    "alert80" BOOLEAN DEFAULT false,
    "alert100" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvusagecounters_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvusageevents" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "location_id" TEXT,
    "period" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "provider" TEXT,
    "providerEventId" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "billableCost" DOUBLE PRECISION DEFAULT 0,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvusageevents_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvusagerecords" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "period" TEXT NOT NULL,
    "metrics" JSONB DEFAULT '[]',
    "totalOverage" DOUBLE PRECISION DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvusagerecords_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvwebhooks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT DEFAULT '',
    "url" TEXT NOT NULL,
    "events" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "secret" TEXT,
    "status" TEXT DEFAULT 'active',
    "lastDeliveryAt" TIMESTAMPTZ(3),
    "lastStatusCode" DOUBLE PRECISION,
    "failureCount" DOUBLE PRECISION DEFAULT 0,
    "deliveries" JSONB DEFAULT '[]',
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvwebhooks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvwebsites" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "publicSlug" TEXT,
    "name" TEXT NOT NULL,
    "org_id" VARCHAR(24),
    "status" TEXT DEFAULT 'draft',
    "domain" TEXT,
    "theme" JSONB DEFAULT '{}',
    "brandKit_id" VARCHAR(24),
    "versions" JSONB DEFAULT '[]',
    "publishedVersion" DOUBLE PRECISION,
    "publishedAt" TIMESTAMPTZ(3),
    "lastEditedBy" VARCHAR(24),
    "navigation" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seo" JSONB,
    "config" JSONB,

    CONSTRAINT "nvwebsites_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvwebsitecomments" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "website_id" VARCHAR(24) NOT NULL,
    "page_id" VARCHAR(24) NOT NULL,
    "content" TEXT,
    "kind" TEXT DEFAULT 'comment',
    "resolved" BOOLEAN DEFAULT false,
    "createdBy" VARCHAR(24),
    "authorName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvwebsitecomments_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvwebsitemessages" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "website_id" VARCHAR(24) NOT NULL,
    "page_id" VARCHAR(24),
    "role" TEXT NOT NULL,
    "content" TEXT,
    "proposal_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvwebsitemessages_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvwebsiteproposals" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "website_id" VARCHAR(24) NOT NULL,
    "page_id" VARCHAR(24) NOT NULL,
    "baseVersion" DOUBLE PRECISION,
    "html" TEXT,
    "css" TEXT,
    "prompt" TEXT,
    "summary" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT DEFAULT 'proposed',
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvwebsiteproposals_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvwebsitereleases" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24) NOT NULL,
    "website_id" VARCHAR(24) NOT NULL,
    "version" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "snapshot" JSONB DEFAULT '[]',
    "navigation" JSONB DEFAULT '[]',
    "theme" JSONB,
    "seo" JSONB,
    "config" JSONB,
    "createdBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvwebsitereleases_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvworkflowruns" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "location_id" TEXT,
    "run_code" TEXT,
    "template_key" TEXT NOT NULL,
    "name" TEXT,
    "status" TEXT DEFAULT 'draft',
    "currentStep" DOUBLE PRECISION DEFAULT 1,
    "input" JSONB DEFAULT '{}',
    "impact" JSONB DEFAULT '{}',
    "note" TEXT,
    "initiatedBy" VARCHAR(24),
    "approval_id" VARCHAR(24),
    "result" JSONB,
    "error" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvworkflowruns_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "nvworkflowtemplates" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT DEFAULT 'organization',
    "description" TEXT,
    "icon" TEXT,
    "popular" BOOLEAN DEFAULT false,
    "requiresApproval" BOOLEAN DEFAULT false,
    "executor" TEXT NOT NULL,
    "steps" JSONB DEFAULT '[]',
    "fields" JSONB DEFAULT '[]',
    "active" BOOLEAN DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nvworkflowtemplates_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "ownercustomfields" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "label" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "kind" TEXT DEFAULT 'text',
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "required" BOOLEAN DEFAULT false,
    "archived" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ownercustomfields_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "ownercustomfieldvalues" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "entity" TEXT NOT NULL,
    "record_id" TEXT NOT NULL,
    "values" JSONB DEFAULT '{}',
    "revision" DOUBLE PRECISION DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ownercustomfieldvalues_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "ownerdatajobs" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "filename" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "rows" JSONB DEFAULT '[]',
    "issues" JSONB DEFAULT '[]',
    "mapping" JSONB,
    "total" DOUBLE PRECISION,
    "imported" DOUBLE PRECISION DEFAULT 0,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ownerdatajobs_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "ownerprivacyrequests" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "kind" TEXT NOT NULL,
    "subjectName" TEXT NOT NULL,
    "subjectEmail" TEXT,
    "note" TEXT,
    "status" TEXT DEFAULT 'received',
    "dueAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ownerprivacyrequests_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "ownersettings" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "sections" JSONB DEFAULT '{}',
    "revision" DOUBLE PRECISION DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ownersettings_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "ownersettingsaudits" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24) NOT NULL,
    "action" TEXT NOT NULL,
    "section" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ownersettingsaudits_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "platformsettings" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "key" TEXT DEFAULT 'global',
    "platformName" TEXT DEFAULT 'KoraAI',
    "defaultLanguage" TEXT DEFAULT 'English',
    "timezone" TEXT DEFAULT 'GMT+1 Europe/Berlin',
    "primaryColor" TEXT DEFAULT '#3b82f6',
    "maintenanceMode" BOOLEAN DEFAULT false,
    "showAnnouncements" BOOLEAN DEFAULT true,
    "lastUpdatedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "platformLogo" JSONB,
    "email" JSONB,
    "partner" JSONB,
    "customer" JSONB,
    "sales" JSONB,
    "territory" JSONB,
    "workflows" JSONB,
    "support" JSONB,
    "security" JSONB,
    "integrations" JSONB,

    CONSTRAINT "platformsettings_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "requests" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "request_id" TEXT,
    "employees_id" VARCHAR(24) NOT NULL,
    "owner_id" VARCHAR(24) NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT DEFAULT 'pending',
    "durationMinutes" DOUBLE PRECISION,
    "reason" TEXT DEFAULT '',
    "adminNote" TEXT DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dateRange" JSONB,

    CONSTRAINT "requests_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "salepartners" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "userId" VARCHAR(24) NOT NULL,
    "businessName" TEXT DEFAULT '',
    "territory_id" VARCHAR(24),
    "commissionRate" DOUBLE PRECISION DEFAULT 20,
    "tier" TEXT DEFAULT 'basic',
    "status" TEXT DEFAULT 'active',
    "totalEarnings" DOUBLE PRECISION DEFAULT 0,
    "totalCustomers" DOUBLE PRECISION DEFAULT 0,
    "totalLeads" DOUBLE PRECISION DEFAULT 0,
    "dealsClosedCount" DOUBLE PRECISION DEFAULT 0,
    "created_by_admin_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salepartners_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "salesanalytics" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "analytics_id" TEXT,
    "period" TEXT DEFAULT 'monthly',
    "periodStart" TIMESTAMPTZ(3) NOT NULL,
    "periodEnd" TIMESTAMPTZ(3) NOT NULL,
    "partner_id" VARCHAR(24),
    "territory_id" VARCHAR(24),
    "totalRevenue" DOUBLE PRECISION DEFAULT 0,
    "totalLeads" DOUBLE PRECISION DEFAULT 0,
    "totalDeals" DOUBLE PRECISION DEFAULT 0,
    "dealsWon" DOUBLE PRECISION DEFAULT 0,
    "conversionRate" DOUBLE PRECISION DEFAULT 0,
    "avgDealValue" DOUBLE PRECISION DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salesanalytics_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "services" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "locationIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "staffIds" VARCHAR(24)[] DEFAULT ARRAY[]::VARCHAR(24)[],
    "published" BOOLEAN DEFAULT false,
    "bufferBefore" DOUBLE PRECISION DEFAULT 0,
    "bufferAfter" DOUBLE PRECISION DEFAULT 0,
    "depositAmount" DOUBLE PRECISION DEFAULT 0,
    "bookingRequiresApproval" BOOLEAN DEFAULT false,
    "archivedAt" TIMESTAMPTZ(3),
    "name" TEXT NOT NULL,
    "description" TEXT DEFAULT '',
    "duration" DOUBLE PRECISION DEFAULT 60,
    "price" DOUBLE PRECISION DEFAULT 0,
    "isActive" BOOLEAN DEFAULT true,
    "owner_id" VARCHAR(24) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "services_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "org_id" VARCHAR(24),
    "planVersion_id" VARCHAR(24),
    "trialEndsAt" TIMESTAMPTZ(3),
    "trialUsed" BOOLEAN DEFAULT false,
    "graceEndsAt" TIMESTAMPTZ(3),
    "owner_id" VARCHAR(24) NOT NULL,
    "plan_id" VARCHAR(24),
    "status" TEXT DEFAULT 'none',
    "billingCycle" TEXT DEFAULT 'monthly',
    "stripeCustomerId" TEXT DEFAULT '',
    "stripeSubscriptionId" TEXT DEFAULT '',
    "currentPeriodStart" TIMESTAMPTZ(3),
    "currentPeriodEnd" TIMESTAMPTZ(3),
    "cancelAtPeriodEnd" BOOLEAN DEFAULT false,
    "memberSince" TIMESTAMPTZ(3),
    "amount" DOUBLE PRECISION DEFAULT 0,
    "referredByPartner_id" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pendingPlan" JSONB,
    "customContract" JSONB,
    "paymentMethod" JSONB,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "subscriptionplans" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "canonicalSlug" TEXT,
    "catalogVersion" DOUBLE PRECISION DEFAULT 0,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "subtitle" TEXT DEFAULT '',
    "description" TEXT DEFAULT '',
    "tagline" TEXT DEFAULT '',
    "dashboardSystemNote" TEXT DEFAULT '',
    "usageItems" JSONB DEFAULT '[]',
    "badgeText" TEXT DEFAULT '',
    "ctaLabel" TEXT DEFAULT 'Start Free Trial',
    "icon" TEXT DEFAULT 'zap',
    "monthlyPrice" DOUBLE PRECISION DEFAULT 0,
    "annualPrice" DOUBLE PRECISION DEFAULT 0,
    "currency" TEXT DEFAULT 'eur',
    "isCustom" BOOLEAN DEFAULT false,
    "partnerCommission" DOUBLE PRECISION DEFAULT 0,
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "highlight" BOOLEAN DEFAULT false,
    "sortOrder" DOUBLE PRECISION DEFAULT 0,
    "isActive" BOOLEAN DEFAULT true,
    "stripeProductId" TEXT DEFAULT '',
    "stripeMonthlyPriceId" TEXT DEFAULT '',
    "stripeAnnualPriceId" TEXT DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "limits" JSONB,

    CONSTRAINT "subscriptionplans_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "supporttickets" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "ticket_id" TEXT,
    "subject" TEXT NOT NULL,
    "type" TEXT DEFAULT 'other',
    "status" TEXT DEFAULT 'open',
    "priority" TEXT DEFAULT 'medium',
    "created_by_partner_id" VARCHAR(24),
    "created_by_employee_id" VARCHAR(24),
    "assigned_to_admin_id" VARCHAR(24),
    "assigned_to_owner_id" VARCHAR(24),
    "replies" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supporttickets_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "owner_id" VARCHAR(24),
    "org_id" VARCHAR(24),
    "employee" VARCHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "priority" TEXT DEFAULT 'medium',
    "dueDate" TIMESTAMPTZ(3),
    "status" TEXT DEFAULT 'pending',
    "assignedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "territories" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "parent_id" VARCHAR(24),
    "delegated_lead_id" VARCHAR(24),
    "capacity" DOUBLE PRECISION DEFAULT 30,
    "industry" TEXT,
    "name" TEXT NOT NULL,
    "region" TEXT DEFAULT '',
    "zipCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "description" TEXT DEFAULT '',
    "assigned_partner_id" VARCHAR(24),
    "status" TEXT DEFAULT 'unassigned',
    "totalLeads" DOUBLE PRECISION DEFAULT 0,
    "totalCustomers" DOUBLE PRECISION DEFAULT 0,
    "totalRevenue" DOUBLE PRECISION DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "territories_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "users" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "isBlocked" BOOLEAN DEFAULT false,
    "tokenVersion" DOUBLE PRECISION DEFAULT 0,
    "mustChangePassword" BOOLEAN DEFAULT false,
    "email" TEXT NOT NULL,
    "phoneNumber" TEXT,
    "businessName" TEXT,
    "businessEmail" TEXT,
    "businessAddress" TEXT,
    "website" TEXT,
    "timezone" TEXT,
    "jobTitle" TEXT,
    "bio" TEXT,
    "password" TEXT NOT NULL,
    "role" TEXT DEFAULT 'business_owner',
    "addedBy" VARCHAR(24),
    "businessOwnerId" VARCHAR(24),
    "service" TEXT,
    "shiftStartTime" TEXT DEFAULT '10:00 AM',
    "shiftEndTime" TEXT DEFAULT '1:00 PM',
    "refreshToken" TEXT DEFAULT '',
    "emailProviders" JSONB DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mfa" JSONB,
    "settings" JSONB,
    "otp" JSONB,
    "resetPasswordOtp" JSONB,
    "verificationInfo" JSONB,
    "profileImage" JSONB,

    CONSTRAINT "users_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "workflows" (
    "_id" VARCHAR(24) NOT NULL DEFAULT generate_object_id(),
    "workflow_id" TEXT,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "admin_id" VARCHAR(24),
    "workflow_type" TEXT DEFAULT '',
    "created_by" VARCHAR(24),
    "assigned_to" VARCHAR(24),
    "priority" TEXT DEFAULT 'medium',
    "status" TEXT DEFAULT 'open',
    "executedAt" TIMESTAMPTZ(3),
    "executedBy" VARCHAR(24),
    "payload" JSONB DEFAULT '{}',
    "steps" JSONB DEFAULT '[]',
    "activities" JSONB DEFAULT '[]',
    "result" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflows_pkey" PRIMARY KEY ("_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "accountings_transaction_id_key" ON "accountings"("transaction_id");

-- CreateIndex
CREATE INDEX "accountings_owner_id_idx" ON "accountings"("owner_id");

-- CreateIndex
CREATE INDEX "accountings_customer_id_idx" ON "accountings"("customer_id");

-- CreateIndex
CREATE INDEX "accountings_appointment_id_idx" ON "accountings"("appointment_id");

-- CreateIndex
CREATE INDEX "activities_user_id_idx" ON "activities"("user_id");

-- CreateIndex
CREATE INDEX "activities_type_idx" ON "activities"("type");

-- CreateIndex
CREATE INDEX "activities_timestamp_idx" ON "activities"("timestamp");

-- CreateIndex
CREATE INDEX "activities_type_timestamp_idx" ON "activities"("type", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "aidatastores_userId_idx" ON "aidatastores"("userId");

-- CreateIndex
CREATE INDEX "appointments_org_id_idx" ON "appointments"("org_id");

-- CreateIndex
CREATE INDEX "appointments_client_idx" ON "appointments"("client");

-- CreateIndex
CREATE INDEX "appointments_customer_idx" ON "appointments"("customer");

-- CreateIndex
CREATE INDEX "appointments_employee_idx" ON "appointments"("employee");

-- CreateIndex
CREATE INDEX "appointments_appointmentDate_idx" ON "appointments"("appointmentDate");

-- CreateIndex
CREATE INDEX "appointments_status_idx" ON "appointments"("status");

-- CreateIndex
CREATE INDEX "appointments_client_appointmentDate_idx" ON "appointments"("client", "appointmentDate");

-- CreateIndex
CREATE INDEX "appointments_service_id_idx" ON "appointments"("service_id");

-- CreateIndex
CREATE INDEX "appointments_bookingAttempt_id_idx" ON "appointments"("bookingAttempt_id");

-- CreateIndex
CREATE INDEX "appointments_createdBy_idx" ON "appointments"("createdBy");

-- CreateIndex
CREATE INDEX "appointments_cancelledBy_idx" ON "appointments"("cancelledBy");

-- CreateIndex
CREATE UNIQUE INDEX "approvals_approval_id_key" ON "approvals"("approval_id");

-- CreateIndex
CREATE INDEX "approvals_requester_id_idx" ON "approvals"("requester_id");

-- CreateIndex
CREATE INDEX "approvals_approved_by_admin_id_idx" ON "approvals"("approved_by_admin_id");

-- CreateIndex
CREATE INDEX "attendances_org_id_idx" ON "attendances"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendances_userId_date_key" ON "attendances"("userId", "date");

-- CreateIndex
CREATE INDEX "blocks_employee_idx" ON "blocks"("employee");

-- CreateIndex
CREATE INDEX "blocks_createdBy_idx" ON "blocks"("createdBy");

-- CreateIndex
CREATE UNIQUE INDEX "businesshelpfeedbacks_owner_id_articleKey_key" ON "businesshelpfeedbacks"("owner_id", "articleKey");

-- CreateIndex
CREATE UNIQUE INDEX "businessrequestdrafts_org_id_key" ON "businessrequestdrafts"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "businesssetups_owner_id_key" ON "businesssetups"("owner_id");

-- CreateIndex
CREATE INDEX "businesssupportattachments_ticket_id_idx" ON "businesssupportattachments"("ticket_id");

-- CreateIndex
CREATE INDEX "businesssupportattachments_owner_id_idx" ON "businesssupportattachments"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "businesstaskdetails_task_id_key" ON "businesstaskdetails"("task_id");

-- CreateIndex
CREATE UNIQUE INDEX "businesstaskoperations_org_id_actor_id_operationId_key" ON "businesstaskoperations"("org_id", "actor_id", "operationId");

-- CreateIndex
CREATE UNIQUE INDEX "businessteamprofiles_employee_id_key" ON "businessteamprofiles"("employee_id");

-- CreateIndex
CREATE INDEX "calendars_user_id_idx" ON "calendars"("user_id");

-- CreateIndex
CREATE INDEX "calendars_related_appointment_id_idx" ON "calendars"("related_appointment_id");

-- CreateIndex
CREATE INDEX "calendars_related_owner_id_idx" ON "calendars"("related_owner_id");

-- CreateIndex
CREATE INDEX "calendars_related_employee_id_idx" ON "calendars"("related_employee_id");

-- CreateIndex
CREATE INDEX "calls_caller_idx" ON "calls"("caller");

-- CreateIndex
CREATE INDEX "calls_receiver_idx" ON "calls"("receiver");

-- CreateIndex
CREATE INDEX "calls_caller_createdAt_idx" ON "calls"("caller", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "calls_receiver_createdAt_idx" ON "calls"("receiver", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "calls_chatId_idx" ON "calls"("chatId");

-- CreateIndex
CREATE INDEX "chats_org_id_idx" ON "chats"("org_id");

-- CreateIndex
CREATE INDEX "chats_participants_idx" ON "chats"("participants");

-- CreateIndex
CREATE INDEX "chats_lastMessageAt_idx" ON "chats"("lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "chats_claimedBy_idx" ON "chats"("claimedBy");

-- CreateIndex
CREATE INDEX "chats_lastMessage_idx" ON "chats"("lastMessage");

-- CreateIndex
CREATE INDEX "customers_org_id_idx" ON "customers"("org_id");

-- CreateIndex
CREATE INDEX "customers_sampleKey_idx" ON "customers"("sampleKey");

-- CreateIndex
CREATE INDEX "customers_owner_id_idx" ON "customers"("owner_id");

-- CreateIndex
CREATE INDEX "customers_partner_id_idx" ON "customers"("partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "customertimecorrections_org_id_user_id_operationId_key" ON "customertimecorrections"("org_id", "user_id", "operationId");

-- CreateIndex
CREATE UNIQUE INDEX "customertimelocks_user_id_key" ON "customertimelocks"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "customertimeoperations_org_id_user_id_operationId_key" ON "customertimeoperations"("org_id", "user_id", "operationId");

-- CreateIndex
CREATE INDEX "deals_partner_id_idx" ON "deals"("partner_id");

-- CreateIndex
CREATE INDEX "deals_customer_id_idx" ON "deals"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "earnings_stripeInvoiceId_key" ON "earnings"("stripeInvoiceId");

-- CreateIndex
CREATE INDEX "earnings_partner_id_idx" ON "earnings"("partner_id");

-- CreateIndex
CREATE INDEX "earnings_deal_id_idx" ON "earnings"("deal_id");

-- CreateIndex
CREATE INDEX "earnings_customer_id_idx" ON "earnings"("customer_id");

-- CreateIndex
CREATE INDEX "earnings_plan_id_idx" ON "earnings"("plan_id");

-- CreateIndex
CREATE INDEX "employees_userId_idx" ON "employees"("userId");

-- CreateIndex
CREATE INDEX "employees_owner_id_idx" ON "employees"("owner_id");

-- CreateIndex
CREATE INDEX "folders_createdBy_idx" ON "folders"("createdBy");

-- CreateIndex
CREATE UNIQUE INDEX "folders_name_createdBy_key" ON "folders"("name", "createdBy");

-- CreateIndex
CREATE INDEX "freeslots_employees_id_idx" ON "freeslots"("employees_id");

-- CreateIndex
CREATE INDEX "freeslots_owner_id_idx" ON "freeslots"("owner_id");

-- CreateIndex
CREATE INDEX "inboxes_createdBy_idx" ON "inboxes"("createdBy");

-- CreateIndex
CREATE INDEX "koraagentconversations_updatedAt_idx" ON "koraagentconversations"("updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "koraagentconversations_user_id_context_key" ON "koraagentconversations"("user_id", "context");

-- CreateIndex
CREATE INDEX "koragos_owner_id_idx" ON "koragos"("owner_id");

-- CreateIndex
CREATE INDEX "koragos_old_employee_id_idx" ON "koragos"("old_employee_id");

-- CreateIndex
CREATE INDEX "leads_org_id_idx" ON "leads"("org_id");

-- CreateIndex
CREATE INDEX "leads_converted_to_org_id_idx" ON "leads"("converted_to_org_id");

-- CreateIndex
CREATE INDEX "leads_owner_id_idx" ON "leads"("owner_id");

-- CreateIndex
CREATE INDEX "leads_territory_id_idx" ON "leads"("territory_id");

-- CreateIndex
CREATE INDEX "leads_converted_to_customer_id_idx" ON "leads"("converted_to_customer_id");

-- CreateIndex
CREATE INDEX "leaves_user_idx" ON "leaves"("user");

-- CreateIndex
CREATE INDEX "leaves_reviewedBy_idx" ON "leaves"("reviewedBy");

-- CreateIndex
CREATE UNIQUE INDEX "leavebalances_user_key" ON "leavebalances"("user");

-- CreateIndex
CREATE INDEX "mails_org_id_idx" ON "mails"("org_id");

-- CreateIndex
CREATE INDEX "mails_from_idx" ON "mails"("from");

-- CreateIndex
CREATE INDEX "mails_to_idx" ON "mails"("to");

-- CreateIndex
CREATE INDEX "mails_isDraft_idx" ON "mails"("isDraft");

-- CreateIndex
CREATE INDEX "mails_from_isDraft_updatedAt_idx" ON "mails"("from", "isDraft", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "mails_to_isDraft_createdAt_idx" ON "mails"("to", "isDraft", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "mails_toEmails_idx" ON "mails"("toEmails");

-- CreateIndex
CREATE INDEX "mails_isStarredBy_idx" ON "mails"("isStarredBy");

-- CreateIndex
CREATE INDEX "mails_isReadBy_idx" ON "mails"("isReadBy");

-- CreateIndex
CREATE INDEX "mails_deletedBy_idx" ON "mails"("deletedBy");

-- CreateIndex
CREATE INDEX "messages_chatId_idx" ON "messages"("chatId");

-- CreateIndex
CREATE INDEX "messages_sender_idx" ON "messages"("sender");

-- CreateIndex
CREATE INDEX "messages_chatId_createdAt_idx" ON "messages"("chatId", "createdAt");

-- CreateIndex
CREATE INDEX "messages_replyTo_idx" ON "messages"("replyTo");

-- CreateIndex
CREATE UNIQUE INDEX "mobileappsettings_user_id_key" ON "mobileappsettings"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "mobilebugreports_reference_key" ON "mobilebugreports"("reference");

-- CreateIndex
CREATE INDEX "mobilebugreports_user_id_idx" ON "mobilebugreports"("user_id");

-- CreateIndex
CREATE INDEX "mobilebugreports_org_id_idx" ON "mobilebugreports"("org_id");

-- CreateIndex
CREATE INDEX "mobilefeedstates_org_id_idx" ON "mobilefeedstates"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "mobilefeedstates_user_id_org_id_key" ON "mobilefeedstates"("user_id", "org_id");

-- CreateIndex
CREATE INDEX "notifications_recipient_idx" ON "notifications"("recipient");

-- CreateIndex
CREATE INDEX "notifications_type_idx" ON "notifications"("type");

-- CreateIndex
CREATE INDEX "notifications_isRead_idx" ON "notifications"("isRead");

-- CreateIndex
CREATE INDEX "notifications_recipient_createdAt_idx" ON "notifications"("recipient", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "notifications_recipient_isRead_createdAt_idx" ON "notifications"("recipient", "isRead", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "notifications_sender_idx" ON "notifications"("sender");

-- CreateIndex
CREATE UNIQUE INDEX "notifies_email_key" ON "notifies"("email");

-- CreateIndex
CREATE UNIQUE INDEX "nvaccessrequests_request_code_key" ON "nvaccessrequests"("request_code");

-- CreateIndex
CREATE INDEX "nvaccessrequests_requested_by_idx" ON "nvaccessrequests"("requested_by");

-- CreateIndex
CREATE INDEX "nvaccessrequests_approval_id_idx" ON "nvaccessrequests"("approval_id");

-- CreateIndex
CREATE INDEX "nvaccessrequests_service_id_idx" ON "nvaccessrequests"("service_id");

-- CreateIndex
CREATE INDEX "nvaccessrequests_environment_id_idx" ON "nvaccessrequests"("environment_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvactions_action_code_key" ON "nvactions"("action_code");

-- CreateIndex
CREATE INDEX "nvactions_approval_id_idx" ON "nvactions"("approval_id");

-- CreateIndex
CREATE INDEX "nvactions_requested_by_id_idx" ON "nvactions"("requested_by_id");

-- CreateIndex
CREATE INDEX "nvactions_conversation_id_idx" ON "nvactions"("conversation_id");

-- CreateIndex
CREATE INDEX "nvactions_investigation_id_idx" ON "nvactions"("investigation_id");

-- CreateIndex
CREATE INDEX "nvapikeys_createdBy_idx" ON "nvapikeys"("createdBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvapprovals_apr_code_key" ON "nvapprovals"("apr_code");

-- CreateIndex
CREATE INDEX "nvapprovals_type_idx" ON "nvapprovals"("type");

-- CreateIndex
CREATE INDEX "nvapprovals_priority_idx" ON "nvapprovals"("priority");

-- CreateIndex
CREATE INDEX "nvapprovals_status_idx" ON "nvapprovals"("status");

-- CreateIndex
CREATE INDEX "nvapprovals_status_createdAt_idx" ON "nvapprovals"("status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "nvapprovals_org_id_idx" ON "nvapprovals"("org_id");

-- CreateIndex
CREATE INDEX "nvapprovals_requestedBy_id_idx" ON "nvapprovals"("requestedBy_id");

-- CreateIndex
CREATE INDEX "nvapprovals_action_id_idx" ON "nvapprovals"("action_id");

-- CreateIndex
CREATE INDEX "nvapprovals_run_id_idx" ON "nvapprovals"("run_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvarticles_slug_key" ON "nvarticles"("slug");

-- CreateIndex
CREATE INDEX "nvarticles_status_idx" ON "nvarticles"("status");

-- CreateIndex
CREATE INDEX "nvarticles_author_id_idx" ON "nvarticles"("author_id");

-- CreateIndex
CREATE INDEX "nvassessmentattempts_learner_id_idx" ON "nvassessmentattempts"("learner_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvassessmentattempts_assignment_id_operationId_key" ON "nvassessmentattempts"("assignment_id", "operationId");

-- CreateIndex
CREATE INDEX "nvassets_org_id_idx" ON "nvassets"("org_id");

-- CreateIndex
CREATE INDEX "nvassets_type_idx" ON "nvassets"("type");

-- CreateIndex
CREATE INDEX "nvassets_uploadedBy_idx" ON "nvassets"("uploadedBy");

-- CreateIndex
CREATE INDEX "nvaudiences_org_id_idx" ON "nvaudiences"("org_id");

-- CreateIndex
CREATE INDEX "nvaudits_createdAt_idx" ON "nvaudits"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "nvaudits_category_createdAt_idx" ON "nvaudits"("category", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "nvaudits_entityType_entityId_idx" ON "nvaudits"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "nvaudits_actor_id_idx" ON "nvaudits"("actor_id");

-- CreateIndex
CREATE INDEX "nvauthsessions_user_id_idx" ON "nvauthsessions"("user_id");

-- CreateIndex
CREATE INDEX "nvauthsessions_expiresAt_idx" ON "nvauthsessions"("expiresAt");

-- CreateIndex
CREATE INDEX "nvautomations_status_idx" ON "nvautomations"("status");

-- CreateIndex
CREATE INDEX "nvautomations_org_id_idx" ON "nvautomations"("org_id");

-- CreateIndex
CREATE INDEX "nvautomations_createdBy_idx" ON "nvautomations"("createdBy");

-- CreateIndex
CREATE INDEX "nvautomationruns_automation_id_idx" ON "nvautomationruns"("automation_id");

-- CreateIndex
CREATE INDEX "nvautomationruns_org_id_idx" ON "nvautomationruns"("org_id");

-- CreateIndex
CREATE INDEX "nvautomationruns_event_id_idx" ON "nvautomationruns"("event_id");

-- CreateIndex
CREATE INDEX "nvautomationruns_approval_id_idx" ON "nvautomationruns"("approval_id");

-- CreateIndex
CREATE INDEX "nvavailabilityrules_org_id_idx" ON "nvavailabilityrules"("org_id");

-- CreateIndex
CREATE INDEX "nvavailabilityrules_staff_id_idx" ON "nvavailabilityrules"("staff_id");

-- CreateIndex
CREATE INDEX "nvbillingchanges_actor_id_idx" ON "nvbillingchanges"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvbillingchanges_org_id_operationId_key" ON "nvbillingchanges"("org_id", "operationId");

-- CreateIndex
CREATE INDEX "nvbillingpolicies_overageConsentBy_idx" ON "nvbillingpolicies"("overageConsentBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvbillingpolicies_org_id_key" ON "nvbillingpolicies"("org_id");

-- CreateIndex
CREATE INDEX "nvblogposts_website_id_idx" ON "nvblogposts"("website_id");

-- CreateIndex
CREATE INDEX "nvblogposts_author_id_idx" ON "nvblogposts"("author_id");

-- CreateIndex
CREATE INDEX "nvbookingattempts_website_id_idx" ON "nvbookingattempts"("website_id");

-- CreateIndex
CREATE INDEX "nvbookingattempts_service_id_idx" ON "nvbookingattempts"("service_id");

-- CreateIndex
CREATE INDEX "nvbookingattempts_staff_id_idx" ON "nvbookingattempts"("staff_id");

-- CreateIndex
CREATE INDEX "nvbookingattempts_customer_id_idx" ON "nvbookingattempts"("customer_id");

-- CreateIndex
CREATE INDEX "nvbookingattempts_appointment_id_idx" ON "nvbookingattempts"("appointment_id");

-- CreateIndex
CREATE INDEX "nvbookingattempts_payment_id_idx" ON "nvbookingattempts"("payment_id");

-- CreateIndex
CREATE INDEX "nvbookingattempts_request_id_idx" ON "nvbookingattempts"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvbookingattempts_org_id_operationId_key" ON "nvbookingattempts"("org_id", "operationId");

-- CreateIndex
CREATE INDEX "nvbrandkits_org_id_idx" ON "nvbrandkits"("org_id");

-- CreateIndex
CREATE INDEX "nvbusinessinvoices_customer_id_idx" ON "nvbusinessinvoices"("customer_id");

-- CreateIndex
CREATE INDEX "nvbusinessinvoices_originalInvoice_id_idx" ON "nvbusinessinvoices"("originalInvoice_id");

-- CreateIndex
CREATE INDEX "nvbusinessinvoices_createdBy_idx" ON "nvbusinessinvoices"("createdBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvbusinessinvoices_org_id_invoiceNo_key" ON "nvbusinessinvoices"("org_id", "invoiceNo");

-- CreateIndex
CREATE INDEX "nvbusinessknowledges_owner_id_idx" ON "nvbusinessknowledges"("owner_id");

-- CreateIndex
CREATE INDEX "nvbusinessknowledges_block_idx" ON "nvbusinessknowledges"("block");

-- CreateIndex
CREATE INDEX "nvbusinessknowledges_owner_id_status_block_updatedAt_idx" ON "nvbusinessknowledges"("owner_id", "status", "block", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "nvbusinesspayments_org_id_idx" ON "nvbusinesspayments"("org_id");

-- CreateIndex
CREATE INDEX "nvbusinesspayments_customer_id_idx" ON "nvbusinesspayments"("customer_id");

-- CreateIndex
CREATE INDEX "nvbusinesspayments_invoice_id_idx" ON "nvbusinesspayments"("invoice_id");

-- CreateIndex
CREATE INDEX "nvbusinesspayments_appointment_id_idx" ON "nvbusinesspayments"("appointment_id");

-- CreateIndex
CREATE INDEX "nvbusinesspayments_refundOf_idx" ON "nvbusinesspayments"("refundOf");

-- CreateIndex
CREATE INDEX "nvbusinessrequests_org_id_idx" ON "nvbusinessrequests"("org_id");

-- CreateIndex
CREATE INDEX "nvbusinessrequests_requestedBy_idx" ON "nvbusinessrequests"("requestedBy");

-- CreateIndex
CREATE INDEX "nvbusinesssupporters_publishedBy_idx" ON "nvbusinesssupporters"("publishedBy");

-- CreateIndex
CREATE INDEX "nvbusinesssupporters_updatedBy_idx" ON "nvbusinesssupporters"("updatedBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvbusinesssupporters_org_id_channel_key" ON "nvbusinesssupporters"("org_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "nvbusinesstasks_operationId_key" ON "nvbusinesstasks"("operationId");

-- CreateIndex
CREATE INDEX "nvbusinesstasks_org_id_idx" ON "nvbusinesstasks"("org_id");

-- CreateIndex
CREATE INDEX "nvbusinesstasks_assignee_id_idx" ON "nvbusinesstasks"("assignee_id");

-- CreateIndex
CREATE INDEX "nvbusinesstasks_claimedBy_idx" ON "nvbusinesstasks"("claimedBy");

-- CreateIndex
CREATE INDEX "nvbusinesstasks_createdBy_idx" ON "nvbusinesstasks"("createdBy");

-- CreateIndex
CREATE INDEX "nvcalendarevents_startsAt_idx" ON "nvcalendarevents"("startsAt");

-- CreateIndex
CREATE INDEX "nvcalendarevents_owner_id_idx" ON "nvcalendarevents"("owner_id");

-- CreateIndex
CREATE INDEX "nvcalendarevents_startsAt_endsAt_idx" ON "nvcalendarevents"("startsAt", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "nvcampaigns_camp_code_key" ON "nvcampaigns"("camp_code");

-- CreateIndex
CREATE INDEX "nvcampaigns_org_id_idx" ON "nvcampaigns"("org_id");

-- CreateIndex
CREATE INDEX "nvcampaigns_status_idx" ON "nvcampaigns"("status");

-- CreateIndex
CREATE INDEX "nvcampaigns_audience_id_idx" ON "nvcampaigns"("audience_id");

-- CreateIndex
CREATE INDEX "nvcampaigns_approval_id_idx" ON "nvcampaigns"("approval_id");

-- CreateIndex
CREATE INDEX "nvcampaigns_owner_id_idx" ON "nvcampaigns"("owner_id");

-- CreateIndex
CREATE INDEX "nvcandidates_job_id_idx" ON "nvcandidates"("job_id");

-- CreateIndex
CREATE INDEX "nvcandidates_stage_idx" ON "nvcandidates"("stage");

-- CreateIndex
CREATE UNIQUE INDEX "nvcases_case_code_key" ON "nvcases"("case_code");

-- CreateIndex
CREATE INDEX "nvcases_org_id_idx" ON "nvcases"("org_id");

-- CreateIndex
CREATE INDEX "nvcases_user_id_idx" ON "nvcases"("user_id");

-- CreateIndex
CREATE INDEX "nvcases_incident_id_idx" ON "nvcases"("incident_id");

-- CreateIndex
CREATE INDEX "nvcases_investigation_id_idx" ON "nvcases"("investigation_id");

-- CreateIndex
CREATE INDEX "nvcases_owner_id_idx" ON "nvcases"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvcertificates_assignment_id_key" ON "nvcertificates"("assignment_id");

-- CreateIndex
CREATE INDEX "nvcertificates_learner_id_idx" ON "nvcertificates"("learner_id");

-- CreateIndex
CREATE INDEX "nvcertificates_revokedBy_idx" ON "nvcertificates"("revokedBy");

-- CreateIndex
CREATE INDEX "nvchangedrafts_owner_id_idx" ON "nvchangedrafts"("owner_id");

-- CreateIndex
CREATE INDEX "nvchangedrafts_service_id_idx" ON "nvchangedrafts"("service_id");

-- CreateIndex
CREATE INDEX "nvchannelconversations_customer_id_idx" ON "nvchannelconversations"("customer_id");

-- CreateIndex
CREATE INDEX "nvchannelconversations_owner_id_idx" ON "nvchannelconversations"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvchannelconversations_org_id_channel_provider_externalId_key" ON "nvchannelconversations"("org_id", "channel", "provider", "externalId");

-- CreateIndex
CREATE INDEX "nvcollections_org_id_idx" ON "nvcollections"("org_id");

-- CreateIndex
CREATE INDEX "nvcollections_createdBy_idx" ON "nvcollections"("createdBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvcommissionrules_rule_code_key" ON "nvcommissionrules"("rule_code");

-- CreateIndex
CREATE INDEX "nvcommissionrules_status_idx" ON "nvcommissionrules"("status");

-- CreateIndex
CREATE INDEX "nvcommissionrules_createdBy_idx" ON "nvcommissionrules"("createdBy");

-- CreateIndex
CREATE INDEX "nvcontentgaps_status_idx" ON "nvcontentgaps"("status");

-- CreateIndex
CREATE INDEX "nvcontentgaps_article_id_idx" ON "nvcontentgaps"("article_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvcontracts_contract_code_key" ON "nvcontracts"("contract_code");

-- CreateIndex
CREATE INDEX "nvcontracts_org_id_idx" ON "nvcontracts"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvconversations_conv_code_key" ON "nvconversations"("conv_code");

-- CreateIndex
CREATE INDEX "nvconversations_owner_id_idx" ON "nvconversations"("owner_id");

-- CreateIndex
CREATE INDEX "nvconversations_folder_id_idx" ON "nvconversations"("folder_id");

-- CreateIndex
CREATE INDEX "nvconversations_owner_id_lastMessageAt_idx" ON "nvconversations"("owner_id", "lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "nvconversations_investigation_id_idx" ON "nvconversations"("investigation_id");

-- CreateIndex
CREATE INDEX "nvconversations_action_id_idx" ON "nvconversations"("action_id");

-- CreateIndex
CREATE INDEX "nvcourseversions_owner_id_idx" ON "nvcourseversions"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvcourseversions_courseKey_version_key" ON "nvcourseversions"("courseKey", "version");

-- CreateIndex
CREATE UNIQUE INDEX "nvcreditrequests_code_key" ON "nvcreditrequests"("code");

-- CreateIndex
CREATE INDEX "nvcreditrequests_requested_by_idx" ON "nvcreditrequests"("requested_by");

-- CreateIndex
CREATE INDEX "nvcreditrequests_status_idx" ON "nvcreditrequests"("status");

-- CreateIndex
CREATE INDEX "nvcreditrequests_case_id_idx" ON "nvcreditrequests"("case_id");

-- CreateIndex
CREATE INDEX "nvcreditrequests_decided_by_idx" ON "nvcreditrequests"("decided_by");

-- CreateIndex
CREATE INDEX "nvcustomerdocs_customer_id_idx" ON "nvcustomerdocs"("customer_id");

-- CreateIndex
CREATE INDEX "nvcustomerdocs_uploadedBy_idx" ON "nvcustomerdocs"("uploadedBy");

-- CreateIndex
CREATE INDEX "nvcustomergroups_org_id_idx" ON "nvcustomergroups"("org_id");

-- CreateIndex
CREATE INDEX "nvcustomerknowledges_org_id_idx" ON "nvcustomerknowledges"("org_id");

-- CreateIndex
CREATE INDEX "nvcustomerknowledges_verifiedBy_idx" ON "nvcustomerknowledges"("verifiedBy");

-- CreateIndex
CREATE INDEX "nvcustomernotes_customer_id_idx" ON "nvcustomernotes"("customer_id");

-- CreateIndex
CREATE INDEX "nvcustomernotes_author_id_idx" ON "nvcustomernotes"("author_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvdeliveryrequests_request_code_key" ON "nvdeliveryrequests"("request_code");

-- CreateIndex
CREATE INDEX "nvdeliveryrequests_requested_by_idx" ON "nvdeliveryrequests"("requested_by");

-- CreateIndex
CREATE INDEX "nvdeliveryrequests_approval_id_idx" ON "nvdeliveryrequests"("approval_id");

-- CreateIndex
CREATE INDEX "nvdeliveryrequests_service_id_idx" ON "nvdeliveryrequests"("service_id");

-- CreateIndex
CREATE INDEX "nvdeliveryrequests_environment_id_idx" ON "nvdeliveryrequests"("environment_id");

-- CreateIndex
CREATE INDEX "nvdeliveryrequests_change_id_idx" ON "nvdeliveryrequests"("change_id");

-- CreateIndex
CREATE INDEX "nvdeliveryrequests_release_id_idx" ON "nvdeliveryrequests"("release_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvdepartments_name_key" ON "nvdepartments"("name");

-- CreateIndex
CREATE INDEX "nvdepartments_lead_id_idx" ON "nvdepartments"("lead_id");

-- CreateIndex
CREATE INDEX "nvdepartments_parent_id_idx" ON "nvdepartments"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvdeployments_deploy_code_key" ON "nvdeployments"("deploy_code");

-- CreateIndex
CREATE INDEX "nvdeployments_environment_id_idx" ON "nvdeployments"("environment_id");

-- CreateIndex
CREATE INDEX "nvdeployments_status_idx" ON "nvdeployments"("status");

-- CreateIndex
CREATE INDEX "nvdeployments_service_id_idx" ON "nvdeployments"("service_id");

-- CreateIndex
CREATE INDEX "nvdeployments_release_id_idx" ON "nvdeployments"("release_id");

-- CreateIndex
CREATE INDEX "nvdeployments_deployedBy_idx" ON "nvdeployments"("deployedBy");

-- CreateIndex
CREATE INDEX "nvdeployments_rollbackOf_idx" ON "nvdeployments"("rollbackOf");

-- CreateIndex
CREATE INDEX "nvdeskshifts_org_id_idx" ON "nvdeskshifts"("org_id");

-- CreateIndex
CREATE INDEX "nvdeskshifts_operator_id_idx" ON "nvdeskshifts"("operator_id");

-- CreateIndex
CREATE INDEX "nvdeskshifts_acceptedBy_idx" ON "nvdeskshifts"("acceptedBy");

-- CreateIndex
CREATE INDEX "nvdeveloperarticlefeedbacks_article_id_idx" ON "nvdeveloperarticlefeedbacks"("article_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvdeveloperarticlefeedbacks_owner_id_article_id_key" ON "nvdeveloperarticlefeedbacks"("owner_id", "article_id");

-- CreateIndex
CREATE INDEX "nvdevelopercoachings_lead_id_idx" ON "nvdevelopercoachings"("lead_id");

-- CreateIndex
CREATE INDEX "nvdevelopercoachings_member_id_idx" ON "nvdevelopercoachings"("member_id");

-- CreateIndex
CREATE INDEX "nvdeveloperhelprequests_owner_id_idx" ON "nvdeveloperhelprequests"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvdiagnosticruns_code_key" ON "nvdiagnosticruns"("code");

-- CreateIndex
CREATE INDEX "nvdiagnosticruns_owner_id_idx" ON "nvdiagnosticruns"("owner_id");

-- CreateIndex
CREATE INDEX "nvdiagnosticruns_case_id_idx" ON "nvdiagnosticruns"("case_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvdomains_domain_key" ON "nvdomains"("domain");

-- CreateIndex
CREATE INDEX "nvdomains_website_id_idx" ON "nvdomains"("website_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvdomainevents_org_id_operationId_key" ON "nvdomainevents"("org_id", "operationId");

-- CreateIndex
CREATE INDEX "nvemailcampaigns_org_id_idx" ON "nvemailcampaigns"("org_id");

-- CreateIndex
CREATE INDEX "nvemailcampaigns_status_idx" ON "nvemailcampaigns"("status");

-- CreateIndex
CREATE INDEX "nvemailcampaigns_audience_id_idx" ON "nvemailcampaigns"("audience_id");

-- CreateIndex
CREATE INDEX "nvemailcampaigns_campaign_id_idx" ON "nvemailcampaigns"("campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvenvironments_slug_key" ON "nvenvironments"("slug");

-- CreateIndex
CREATE INDEX "nvenvironments_currentRelease_id_idx" ON "nvenvironments"("currentRelease_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvescalations_esc_code_key" ON "nvescalations"("esc_code");

-- CreateIndex
CREATE INDEX "nvescalations_state_idx" ON "nvescalations"("state");

-- CreateIndex
CREATE INDEX "nvescalations_org_id_idx" ON "nvescalations"("org_id");

-- CreateIndex
CREATE INDEX "nvescalations_conversation_id_idx" ON "nvescalations"("conversation_id");

-- CreateIndex
CREATE INDEX "nvescalations_supportOwner_id_idx" ON "nvescalations"("supportOwner_id");

-- CreateIndex
CREATE INDEX "nvescalations_targetOwner_id_idx" ON "nvescalations"("targetOwner_id");

-- CreateIndex
CREATE INDEX "nvescalations_approval_id_idx" ON "nvescalations"("approval_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvexpenses_expense_code_key" ON "nvexpenses"("expense_code");

-- CreateIndex
CREATE INDEX "nvexpenses_org_id_idx" ON "nvexpenses"("org_id");

-- CreateIndex
CREATE INDEX "nvexpenses_category_idx" ON "nvexpenses"("category");

-- CreateIndex
CREATE INDEX "nvexpenses_date_idx" ON "nvexpenses"("date");

-- CreateIndex
CREATE INDEX "nvexpenses_transaction_id_idx" ON "nvexpenses"("transaction_id");

-- CreateIndex
CREATE INDEX "nvexpenses_approvedBy_idx" ON "nvexpenses"("approvedBy");

-- CreateIndex
CREATE INDEX "nvexpenses_createdBy_idx" ON "nvexpenses"("createdBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvfinanceperiods_period_key" ON "nvfinanceperiods"("period");

-- CreateIndex
CREATE INDEX "nvfinanceperiods_closedBy_idx" ON "nvfinanceperiods"("closedBy");

-- CreateIndex
CREATE INDEX "nvfolders_owner_id_idx" ON "nvfolders"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvincidents_inc_code_key" ON "nvincidents"("inc_code");

-- CreateIndex
CREATE INDEX "nvincidents_severity_idx" ON "nvincidents"("severity");

-- CreateIndex
CREATE INDEX "nvincidents_status_idx" ON "nvincidents"("status");

-- CreateIndex
CREATE INDEX "nvincidents_commander_id_idx" ON "nvincidents"("commander_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvintegrations_provider_key" ON "nvintegrations"("provider");

-- CreateIndex
CREATE UNIQUE INDEX "nvinvestigations_inv_code_key" ON "nvinvestigations"("inv_code");

-- CreateIndex
CREATE INDEX "nvinvestigations_owner_id_idx" ON "nvinvestigations"("owner_id");

-- CreateIndex
CREATE INDEX "nvinvestigations_conversation_id_idx" ON "nvinvestigations"("conversation_id");

-- CreateIndex
CREATE INDEX "nvinvestigations_case_id_idx" ON "nvinvestigations"("case_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvinvoices_invoice_no_key" ON "nvinvoices"("invoice_no");

-- CreateIndex
CREATE INDEX "nvinvoices_org_id_idx" ON "nvinvoices"("org_id");

-- CreateIndex
CREATE INDEX "nvinvoices_status_idx" ON "nvinvoices"("status");

-- CreateIndex
CREATE INDEX "nvinvoices_status_dueAt_idx" ON "nvinvoices"("status", "dueAt");

-- CreateIndex
CREATE INDEX "nvinvoices_partner_id_idx" ON "nvinvoices"("partner_id");

-- CreateIndex
CREATE INDEX "nvjobopenings_department_id_idx" ON "nvjobopenings"("department_id");

-- CreateIndex
CREATE INDEX "nvjobopenings_hiringManager_id_idx" ON "nvjobopenings"("hiringManager_id");

-- CreateIndex
CREATE INDEX "nvknowledges_domain_idx" ON "nvknowledges"("domain");

-- CreateIndex
CREATE INDEX "nvknowledges_source_id_idx" ON "nvknowledges"("source_id");

-- CreateIndex
CREATE INDEX "nvknowledges_addedBy_idx" ON "nvknowledges"("addedBy");

-- CreateIndex
CREATE INDEX "nvknowledges_reviewedBy_idx" ON "nvknowledges"("reviewedBy");

-- CreateIndex
CREATE INDEX "nvknowledgesources_addedBy_idx" ON "nvknowledgesources"("addedBy");

-- CreateIndex
CREATE INDEX "nvleadactivities_lead_id_idx" ON "nvleadactivities"("lead_id");

-- CreateIndex
CREATE INDEX "nvleadactivities_actor_id_idx" ON "nvleadactivities"("actor_id");

-- CreateIndex
CREATE INDEX "nvleadoffers_lead_id_idx" ON "nvleadoffers"("lead_id");

-- CreateIndex
CREATE INDEX "nvleadoffers_previous_id_idx" ON "nvleadoffers"("previous_id");

-- CreateIndex
CREATE INDEX "nvleadoffers_approval_id_idx" ON "nvleadoffers"("approval_id");

-- CreateIndex
CREATE INDEX "nvleadoffers_plan_id_idx" ON "nvleadoffers"("plan_id");

-- CreateIndex
CREATE INDEX "nvleadoffers_createdBy_idx" ON "nvleadoffers"("createdBy");

-- CreateIndex
CREATE INDEX "nvlearningassignments_learner_id_idx" ON "nvlearningassignments"("learner_id");

-- CreateIndex
CREATE INDEX "nvlearningassignments_course_id_idx" ON "nvlearningassignments"("course_id");

-- CreateIndex
CREATE INDEX "nvlearningassignments_assignedBy_idx" ON "nvlearningassignments"("assignedBy");

-- CreateIndex
CREATE INDEX "nvlearningassignments_certificate_id_idx" ON "nvlearningassignments"("certificate_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvlearningassignments_learner_id_course_id_key" ON "nvlearningassignments"("learner_id", "course_id");

-- CreateIndex
CREATE INDEX "nvliveevents_kind_idx" ON "nvliveevents"("kind");

-- CreateIndex
CREATE INDEX "nvliveevents_at_idx" ON "nvliveevents"("at");

-- CreateIndex
CREATE INDEX "nvliveevents_org_id_idx" ON "nvliveevents"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvlivesessions_session_code_key" ON "nvlivesessions"("session_code");

-- CreateIndex
CREATE INDEX "nvlivesessions_org_id_idx" ON "nvlivesessions"("org_id");

-- CreateIndex
CREATE INDEX "nvlivesessions_location_id_idx" ON "nvlivesessions"("location_id");

-- CreateIndex
CREATE INDEX "nvlivesessions_status_idx" ON "nvlivesessions"("status");

-- CreateIndex
CREATE INDEX "nvlivesessions_status_startedAt_idx" ON "nvlivesessions"("status", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "nvlivesessions_agent_id_idx" ON "nvlivesessions"("agent_id");

-- CreateIndex
CREATE INDEX "nvlivesessions_incident_id_idx" ON "nvlivesessions"("incident_id");

-- CreateIndex
CREATE INDEX "nvmemberships_user_id_idx" ON "nvmemberships"("user_id");

-- CreateIndex
CREATE INDEX "nvmemberships_org_id_idx" ON "nvmemberships"("org_id");

-- CreateIndex
CREATE INDEX "nvmemberships_invitedBy_idx" ON "nvmemberships"("invitedBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvmemberships_user_id_org_id_key" ON "nvmemberships"("user_id", "org_id");

-- CreateIndex
CREATE INDEX "nvofficedocs_org_id_idx" ON "nvofficedocs"("org_id");

-- CreateIndex
CREATE INDEX "nvofficedocs_kind_idx" ON "nvofficedocs"("kind");

-- CreateIndex
CREATE INDEX "nvofficedocs_owner_id_idx" ON "nvofficedocs"("owner_id");

-- CreateIndex
CREATE INDEX "nvofficedocs_lastEditedBy_idx" ON "nvofficedocs"("lastEditedBy");

-- CreateIndex
CREATE INDEX "nvonboardings_member_id_idx" ON "nvonboardings"("member_id");

-- CreateIndex
CREATE INDEX "nvorgactivities_org_id_idx" ON "nvorgactivities"("org_id");

-- CreateIndex
CREATE INDEX "nvorgactivities_actor_id_idx" ON "nvorgactivities"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvorganizations_org_code_key" ON "nvorganizations"("org_code");

-- CreateIndex
CREATE UNIQUE INDEX "nvorganizations_commercialKey_key" ON "nvorganizations"("commercialKey");

-- CreateIndex
CREATE INDEX "nvorganizations_status_idx" ON "nvorganizations"("status");

-- CreateIndex
CREATE INDEX "nvorganizations_owner_id_idx" ON "nvorganizations"("owner_id");

-- CreateIndex
CREATE INDEX "nvorganizations_planSlug_idx" ON "nvorganizations"("planSlug");

-- CreateIndex
CREATE INDEX "nvorganizations_plan_id_idx" ON "nvorganizations"("plan_id");

-- CreateIndex
CREATE INDEX "nvorganizations_referredByPartner_id_idx" ON "nvorganizations"("referredByPartner_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvoutboxes_operationId_key" ON "nvoutboxes"("operationId");

-- CreateIndex
CREATE INDEX "nvoutboxes_org_id_idx" ON "nvoutboxes"("org_id");

-- CreateIndex
CREATE INDEX "nvoutboxes_createdBy_idx" ON "nvoutboxes"("createdBy");

-- CreateIndex
CREATE INDEX "nvpartnerportfolios_lead_id_idx" ON "nvpartnerportfolios"("lead_id");

-- CreateIndex
CREATE INDEX "nvpartnerportfolios_primary_id_idx" ON "nvpartnerportfolios"("primary_id");

-- CreateIndex
CREATE INDEX "nvpartnerportfolios_partner_id_idx" ON "nvpartnerportfolios"("partner_id");

-- CreateIndex
CREATE INDEX "nvpartnerportfolios_secondary_id_idx" ON "nvpartnerportfolios"("secondary_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvpayouts_payout_code_key" ON "nvpayouts"("payout_code");

-- CreateIndex
CREATE INDEX "nvpayouts_partner_id_idx" ON "nvpayouts"("partner_id");

-- CreateIndex
CREATE INDEX "nvpayouts_status_idx" ON "nvpayouts"("status");

-- CreateIndex
CREATE INDEX "nvpayouts_rule_id_idx" ON "nvpayouts"("rule_id");

-- CreateIndex
CREATE INDEX "nvpayouts_approval_id_idx" ON "nvpayouts"("approval_id");

-- CreateIndex
CREATE INDEX "nvpayouts_approvedBy_idx" ON "nvpayouts"("approvedBy");

-- CreateIndex
CREATE INDEX "nvpayouts_transaction_id_idx" ON "nvpayouts"("transaction_id");

-- CreateIndex
CREATE INDEX "nvpeopleassignments_actor_id_idx" ON "nvpeopleassignments"("actor_id");

-- CreateIndex
CREATE INDEX "nvpeopleassignments_entity_id_idx" ON "nvpeopleassignments"("entity_id");

-- CreateIndex
CREATE INDEX "nvpeopleassignments_grantedBy_idx" ON "nvpeopleassignments"("grantedBy");

-- CreateIndex
CREATE INDEX "nvpeoplecoachings_owner_id_idx" ON "nvpeoplecoachings"("owner_id");

-- CreateIndex
CREATE INDEX "nvpeoplecoachings_member_id_idx" ON "nvpeoplecoachings"("member_id");

-- CreateIndex
CREATE INDEX "nvpeoplecoverages_owner_id_idx" ON "nvpeoplecoverages"("owner_id");

-- CreateIndex
CREATE INDEX "nvpeoplecoverages_primary_id_idx" ON "nvpeoplecoverages"("primary_id");

-- CreateIndex
CREATE INDEX "nvpeoplecoverages_backup_id_idx" ON "nvpeoplecoverages"("backup_id");

-- CreateIndex
CREATE INDEX "nvpeoplehelpfeedbacks_article_id_idx" ON "nvpeoplehelpfeedbacks"("article_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvpeoplehelpfeedbacks_owner_id_article_id_key" ON "nvpeoplehelpfeedbacks"("owner_id", "article_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvpeoplerequests_request_code_key" ON "nvpeoplerequests"("request_code");

-- CreateIndex
CREATE INDEX "nvpeoplerequests_owner_id_idx" ON "nvpeoplerequests"("owner_id");

-- CreateIndex
CREATE INDEX "nvpeoplerequests_member_id_idx" ON "nvpeoplerequests"("member_id");

-- CreateIndex
CREATE INDEX "nvpeoplerequests_approval_id_idx" ON "nvpeoplerequests"("approval_id");

-- CreateIndex
CREATE INDEX "nvperformancereviews_member_id_idx" ON "nvperformancereviews"("member_id");

-- CreateIndex
CREATE INDEX "nvperformancereviews_reviewer_id_idx" ON "nvperformancereviews"("reviewer_id");

-- CreateIndex
CREATE INDEX "nvpersonalmemories_owner_id_idx" ON "nvpersonalmemories"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvplanversions_slug_version_key" ON "nvplanversions"("slug", "version");

-- CreateIndex
CREATE INDEX "nvportalchallenges_org_id_idx" ON "nvportalchallenges"("org_id");

-- CreateIndex
CREATE INDEX "nvportalchallenges_customer_id_idx" ON "nvportalchallenges"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvprivacyrequests_request_code_key" ON "nvprivacyrequests"("request_code");

-- CreateIndex
CREATE INDEX "nvprivacyrequests_org_id_idx" ON "nvprivacyrequests"("org_id");

-- CreateIndex
CREATE INDEX "nvprivacyrequests_handledBy_idx" ON "nvprivacyrequests"("handledBy");

-- CreateIndex
CREATE INDEX "nvproducts_org_id_idx" ON "nvproducts"("org_id");

-- CreateIndex
CREATE INDEX "nvproviderevents_org_id_idx" ON "nvproviderevents"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvproviderevents_provider_eventId_key" ON "nvproviderevents"("provider", "eventId");

-- CreateIndex
CREATE INDEX "nvpurchaseorders_org_id_idx" ON "nvpurchaseorders"("org_id");

-- CreateIndex
CREATE INDEX "nvpurchaseorders_supplier_id_idx" ON "nvpurchaseorders"("supplier_id");

-- CreateIndex
CREATE INDEX "nvpurchaseorders_approval_id_idx" ON "nvpurchaseorders"("approval_id");

-- CreateIndex
CREATE INDEX "nvpurchaseorders_createdBy_idx" ON "nvpurchaseorders"("createdBy");

-- CreateIndex
CREATE INDEX "nvqualityreviews_conversation_id_idx" ON "nvqualityreviews"("conversation_id");

-- CreateIndex
CREATE INDEX "nvqualityreviews_agent_id_idx" ON "nvqualityreviews"("agent_id");

-- CreateIndex
CREATE INDEX "nvqualityreviews_reviewer_id_idx" ON "nvqualityreviews"("reviewer_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvqueues_name_key" ON "nvqueues"("name");

-- CreateIndex
CREATE UNIQUE INDEX "nvqueues_slug_key" ON "nvqueues"("slug");

-- CreateIndex
CREATE INDEX "nvqueueitems_queue_id_idx" ON "nvqueueitems"("queue_id");

-- CreateIndex
CREATE INDEX "nvqueueitems_case_id_idx" ON "nvqueueitems"("case_id");

-- CreateIndex
CREATE INDEX "nvqueueitems_conversation_id_idx" ON "nvqueueitems"("conversation_id");

-- CreateIndex
CREATE INDEX "nvqueueitems_org_id_idx" ON "nvqueueitems"("org_id");

-- CreateIndex
CREATE INDEX "nvqueueitems_owner_id_idx" ON "nvqueueitems"("owner_id");

-- CreateIndex
CREATE INDEX "nvqueueitems_offeredTo_idx" ON "nvqueueitems"("offeredTo");

-- CreateIndex
CREATE INDEX "nvredirects_website_id_idx" ON "nvredirects"("website_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvrefunds_refund_code_key" ON "nvrefunds"("refund_code");

-- CreateIndex
CREATE INDEX "nvrefunds_invoice_id_idx" ON "nvrefunds"("invoice_id");

-- CreateIndex
CREATE INDEX "nvrefunds_org_id_idx" ON "nvrefunds"("org_id");

-- CreateIndex
CREATE INDEX "nvrefunds_approval_id_idx" ON "nvrefunds"("approval_id");

-- CreateIndex
CREATE INDEX "nvrefunds_requestedBy_idx" ON "nvrefunds"("requestedBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvreleases_version_key" ON "nvreleases"("version");

-- CreateIndex
CREATE INDEX "nvreleases_status_idx" ON "nvreleases"("status");

-- CreateIndex
CREATE INDEX "nvreleases_createdBy_idx" ON "nvreleases"("createdBy");

-- CreateIndex
CREATE INDEX "nvreservationblocks_expiresAt_idx" ON "nvreservationblocks"("expiresAt");

-- CreateIndex
CREATE INDEX "nvreservationblocks_staff_id_idx" ON "nvreservationblocks"("staff_id");

-- CreateIndex
CREATE INDEX "nvreservationblocks_attempt_id_idx" ON "nvreservationblocks"("attempt_id");

-- CreateIndex
CREATE INDEX "nvreservationblocks_appointment_id_idx" ON "nvreservationblocks"("appointment_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvreservationblocks_org_id_staff_id_at_key" ON "nvreservationblocks"("org_id", "staff_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "nvroles_name_key" ON "nvroles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "nvroles_slug_key" ON "nvroles"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "nvsalesaccruals_sourceEvent_key" ON "nvsalesaccruals"("sourceEvent");

-- CreateIndex
CREATE INDEX "nvsalesaccruals_partner_id_idx" ON "nvsalesaccruals"("partner_id");

-- CreateIndex
CREATE INDEX "nvsalesaccruals_lead_id_idx" ON "nvsalesaccruals"("lead_id");

-- CreateIndex
CREATE INDEX "nvsalesaccruals_org_id_idx" ON "nvsalesaccruals"("org_id");

-- CreateIndex
CREATE INDEX "nvsalesaccruals_rule_id_idx" ON "nvsalesaccruals"("rule_id");

-- CreateIndex
CREATE INDEX "nvsalesaccruals_payout_id_idx" ON "nvsalesaccruals"("payout_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvsalespreferences_user_id_key" ON "nvsalespreferences"("user_id");

-- CreateIndex
CREATE INDEX "nvsalesrequests_owner_id_idx" ON "nvsalesrequests"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvservices_slug_key" ON "nvservices"("slug");

-- CreateIndex
CREATE INDEX "nvservices_status_idx" ON "nvservices"("status");

-- CreateIndex
CREATE UNIQUE INDEX "nvserviceownerships_service_id_key" ON "nvserviceownerships"("service_id");

-- CreateIndex
CREATE INDEX "nvserviceownerships_lead_id_idx" ON "nvserviceownerships"("lead_id");

-- CreateIndex
CREATE INDEX "nvserviceownerships_primary_id_idx" ON "nvserviceownerships"("primary_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvsettings_key_key" ON "nvsettings"("key");

-- CreateIndex
CREATE INDEX "nvsettings_lastUpdatedBy_idx" ON "nvsettings"("lastUpdatedBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvsiteorders_order_code_key" ON "nvsiteorders"("order_code");

-- CreateIndex
CREATE INDEX "nvsiteorders_website_id_idx" ON "nvsiteorders"("website_id");

-- CreateIndex
CREATE INDEX "nvsitepages_website_id_idx" ON "nvsitepages"("website_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvsitepages_website_id_slug_key" ON "nvsitepages"("website_id", "slug");

-- CreateIndex
CREATE INDEX "nvsiteproducts_website_id_idx" ON "nvsiteproducts"("website_id");

-- CreateIndex
CREATE INDEX "nvsiteservices_website_id_idx" ON "nvsiteservices"("website_id");

-- CreateIndex
CREATE INDEX "nvsocialaccounts_org_id_idx" ON "nvsocialaccounts"("org_id");

-- CreateIndex
CREATE INDEX "nvsocialposts_org_id_idx" ON "nvsocialposts"("org_id");

-- CreateIndex
CREATE INDEX "nvsocialposts_status_idx" ON "nvsocialposts"("status");

-- CreateIndex
CREATE INDEX "nvsocialposts_campaign_id_idx" ON "nvsocialposts"("campaign_id");

-- CreateIndex
CREATE INDEX "nvsocialposts_createdBy_idx" ON "nvsocialposts"("createdBy");

-- CreateIndex
CREATE INDEX "nvstocks_product_id_idx" ON "nvstocks"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvstocks_org_id_location_id_product_id_variant_key" ON "nvstocks"("org_id", "location_id", "product_id", "variant");

-- CreateIndex
CREATE INDEX "nvstockmovements_product_id_idx" ON "nvstockmovements"("product_id");

-- CreateIndex
CREATE INDEX "nvstockmovements_actor_id_idx" ON "nvstockmovements"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvstockmovements_org_id_operationId_key" ON "nvstockmovements"("org_id", "operationId");

-- CreateIndex
CREATE UNIQUE INDEX "nvstripeevents_eventId_key" ON "nvstripeevents"("eventId");

-- CreateIndex
CREATE INDEX "nvsuppliers_org_id_idx" ON "nvsuppliers"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvsupportconversations_conv_code_key" ON "nvsupportconversations"("conv_code");

-- CreateIndex
CREATE INDEX "nvsupportconversations_org_id_idx" ON "nvsupportconversations"("org_id");

-- CreateIndex
CREATE INDEX "nvsupportconversations_status_idx" ON "nvsupportconversations"("status");

-- CreateIndex
CREATE INDEX "nvsupportconversations_priority_idx" ON "nvsupportconversations"("priority");

-- CreateIndex
CREATE INDEX "nvsupportconversations_status_priority_createdAt_idx" ON "nvsupportconversations"("status", "priority", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "nvsupportconversations_queue_id_idx" ON "nvsupportconversations"("queue_id");

-- CreateIndex
CREATE INDEX "nvsupportconversations_owner_id_idx" ON "nvsupportconversations"("owner_id");

-- CreateIndex
CREATE INDEX "nvsupportconversations_escalation_id_idx" ON "nvsupportconversations"("escalation_id");

-- CreateIndex
CREATE INDEX "nvsupportconversations_ticket_id_idx" ON "nvsupportconversations"("ticket_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvtasks_task_code_key" ON "nvtasks"("task_code");

-- CreateIndex
CREATE INDEX "nvtasks_status_idx" ON "nvtasks"("status");

-- CreateIndex
CREATE INDEX "nvtasks_assignee_id_idx" ON "nvtasks"("assignee_id");

-- CreateIndex
CREATE INDEX "nvtasks_assignedBy_idx" ON "nvtasks"("assignedBy");

-- CreateIndex
CREATE INDEX "nvtasks_org_id_idx" ON "nvtasks"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvteammembers_member_code_key" ON "nvteammembers"("member_code");

-- CreateIndex
CREATE INDEX "nvteammembers_user_id_idx" ON "nvteammembers"("user_id");

-- CreateIndex
CREATE INDEX "nvteammembers_status_idx" ON "nvteammembers"("status");

-- CreateIndex
CREATE INDEX "nvteammembers_department_id_idx" ON "nvteammembers"("department_id");

-- CreateIndex
CREATE INDEX "nvteammembers_role_id_idx" ON "nvteammembers"("role_id");

-- CreateIndex
CREATE INDEX "nvteammembers_manager_id_idx" ON "nvteammembers"("manager_id");

-- CreateIndex
CREATE INDEX "nvteamprojects_lead_id_idx" ON "nvteamprojects"("lead_id");

-- CreateIndex
CREATE INDEX "nvtenantaccesses_org_id_idx" ON "nvtenantaccesses"("org_id");

-- CreateIndex
CREATE INDEX "nvtenantaccesses_actor_id_idx" ON "nvtenantaccesses"("actor_id");

-- CreateIndex
CREATE INDEX "nvtenantaccesses_status_idx" ON "nvtenantaccesses"("status");

-- CreateIndex
CREATE INDEX "nvtenantaccesses_org_id_actor_id_status_expiresAt_idx" ON "nvtenantaccesses"("org_id", "actor_id", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "nvtenantaccesses_approvedBy_idx" ON "nvtenantaccesses"("approvedBy");

-- CreateIndex
CREATE INDEX "nvtenantaccesses_approval_id_idx" ON "nvtenantaccesses"("approval_id");

-- CreateIndex
CREATE INDEX "nvtenantaccesses_revokedBy_idx" ON "nvtenantaccesses"("revokedBy");

-- CreateIndex
CREATE INDEX "nvtimecorrections_user_id_idx" ON "nvtimecorrections"("user_id");

-- CreateIndex
CREATE INDEX "nvtimecorrections_entry_id_idx" ON "nvtimecorrections"("entry_id");

-- CreateIndex
CREATE INDEX "nvtimeentries_org_id_idx" ON "nvtimeentries"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvtimeentries_user_id_operationId_key" ON "nvtimeentries"("user_id", "operationId");

-- CreateIndex
CREATE INDEX "nvtimeoffs_member_id_idx" ON "nvtimeoffs"("member_id");

-- CreateIndex
CREATE INDEX "nvtimeoffs_decidedBy_idx" ON "nvtimeoffs"("decidedBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvtimestates_user_id_key" ON "nvtimestates"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvtraces_trace_id_key" ON "nvtraces"("trace_id");

-- CreateIndex
CREATE INDEX "nvtraces_status_idx" ON "nvtraces"("status");

-- CreateIndex
CREATE INDEX "nvtraces_startedAt_idx" ON "nvtraces"("startedAt");

-- CreateIndex
CREATE INDEX "nvtraces_org_id_idx" ON "nvtraces"("org_id");

-- CreateIndex
CREATE INDEX "nvtraces_incident_id_idx" ON "nvtraces"("incident_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvtransactions_txn_code_key" ON "nvtransactions"("txn_code");

-- CreateIndex
CREATE INDEX "nvtransactions_account_id_idx" ON "nvtransactions"("account_id");

-- CreateIndex
CREATE INDEX "nvtransactions_date_idx" ON "nvtransactions"("date");

-- CreateIndex
CREATE INDEX "nvtransactions_category_idx" ON "nvtransactions"("category");

-- CreateIndex
CREATE INDEX "nvtransactions_invoice_id_idx" ON "nvtransactions"("invoice_id");

-- CreateIndex
CREATE INDEX "nvtransactions_expense_id_idx" ON "nvtransactions"("expense_id");

-- CreateIndex
CREATE INDEX "nvtransactions_payout_id_idx" ON "nvtransactions"("payout_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvusagecounters_org_id_period_metric_key" ON "nvusagecounters"("org_id", "period", "metric");

-- CreateIndex
CREATE INDEX "nvusageevents_org_id_period_metric_idx" ON "nvusageevents"("org_id", "period", "metric");

-- CreateIndex
CREATE UNIQUE INDEX "nvusageevents_org_id_metric_provider_providerEventId_key" ON "nvusageevents"("org_id", "metric", "provider", "providerEventId");

-- CreateIndex
CREATE INDEX "nvusagerecords_org_id_idx" ON "nvusagerecords"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvusagerecords_org_id_period_key" ON "nvusagerecords"("org_id", "period");

-- CreateIndex
CREATE INDEX "nvwebhooks_createdBy_idx" ON "nvwebhooks"("createdBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvwebsites_publicSlug_key" ON "nvwebsites"("publicSlug");

-- CreateIndex
CREATE INDEX "nvwebsites_org_id_idx" ON "nvwebsites"("org_id");

-- CreateIndex
CREATE INDEX "nvwebsites_brandKit_id_idx" ON "nvwebsites"("brandKit_id");

-- CreateIndex
CREATE INDEX "nvwebsites_lastEditedBy_idx" ON "nvwebsites"("lastEditedBy");

-- CreateIndex
CREATE INDEX "nvwebsitecomments_website_id_idx" ON "nvwebsitecomments"("website_id");

-- CreateIndex
CREATE INDEX "nvwebsitecomments_org_id_idx" ON "nvwebsitecomments"("org_id");

-- CreateIndex
CREATE INDEX "nvwebsitecomments_page_id_idx" ON "nvwebsitecomments"("page_id");

-- CreateIndex
CREATE INDEX "nvwebsitecomments_createdBy_idx" ON "nvwebsitecomments"("createdBy");

-- CreateIndex
CREATE INDEX "nvwebsitemessages_website_id_idx" ON "nvwebsitemessages"("website_id");

-- CreateIndex
CREATE INDEX "nvwebsitemessages_org_id_idx" ON "nvwebsitemessages"("org_id");

-- CreateIndex
CREATE INDEX "nvwebsitemessages_page_id_idx" ON "nvwebsitemessages"("page_id");

-- CreateIndex
CREATE INDEX "nvwebsitemessages_proposal_id_idx" ON "nvwebsitemessages"("proposal_id");

-- CreateIndex
CREATE INDEX "nvwebsiteproposals_website_id_idx" ON "nvwebsiteproposals"("website_id");

-- CreateIndex
CREATE INDEX "nvwebsiteproposals_org_id_idx" ON "nvwebsiteproposals"("org_id");

-- CreateIndex
CREATE INDEX "nvwebsiteproposals_page_id_idx" ON "nvwebsiteproposals"("page_id");

-- CreateIndex
CREATE INDEX "nvwebsiteproposals_createdBy_idx" ON "nvwebsiteproposals"("createdBy");

-- CreateIndex
CREATE INDEX "nvwebsitereleases_website_id_idx" ON "nvwebsitereleases"("website_id");

-- CreateIndex
CREATE INDEX "nvwebsitereleases_org_id_idx" ON "nvwebsitereleases"("org_id");

-- CreateIndex
CREATE INDEX "nvwebsitereleases_createdBy_idx" ON "nvwebsitereleases"("createdBy");

-- CreateIndex
CREATE UNIQUE INDEX "nvwebsitereleases_website_id_version_key" ON "nvwebsitereleases"("website_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "nvworkflowruns_run_code_key" ON "nvworkflowruns"("run_code");

-- CreateIndex
CREATE INDEX "nvworkflowruns_org_id_idx" ON "nvworkflowruns"("org_id");

-- CreateIndex
CREATE INDEX "nvworkflowruns_template_key_idx" ON "nvworkflowruns"("template_key");

-- CreateIndex
CREATE INDEX "nvworkflowruns_status_idx" ON "nvworkflowruns"("status");

-- CreateIndex
CREATE INDEX "nvworkflowruns_initiatedBy_idx" ON "nvworkflowruns"("initiatedBy");

-- CreateIndex
CREATE INDEX "nvworkflowruns_approval_id_idx" ON "nvworkflowruns"("approval_id");

-- CreateIndex
CREATE UNIQUE INDEX "nvworkflowtemplates_key_key" ON "nvworkflowtemplates"("key");

-- CreateIndex
CREATE INDEX "ownercustomfields_owner_id_idx" ON "ownercustomfields"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "ownercustomfields_owner_id_entity_key_key" ON "ownercustomfields"("owner_id", "entity", "key");

-- CreateIndex
CREATE INDEX "ownercustomfieldvalues_owner_id_idx" ON "ownercustomfieldvalues"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "ownercustomfieldvalues_owner_id_entity_record_id_key" ON "ownercustomfieldvalues"("owner_id", "entity", "record_id");

-- CreateIndex
CREATE INDEX "ownerdatajobs_owner_id_idx" ON "ownerdatajobs"("owner_id");

-- CreateIndex
CREATE INDEX "ownerprivacyrequests_owner_id_idx" ON "ownerprivacyrequests"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "ownersettings_owner_id_key" ON "ownersettings"("owner_id");

-- CreateIndex
CREATE INDEX "ownersettingsaudits_owner_id_idx" ON "ownersettingsaudits"("owner_id");

-- CreateIndex
CREATE INDEX "ownersettingsaudits_owner_id_createdAt_idx" ON "ownersettingsaudits"("owner_id", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "platformsettings_key_key" ON "platformsettings"("key");

-- CreateIndex
CREATE INDEX "platformsettings_lastUpdatedBy_idx" ON "platformsettings"("lastUpdatedBy");

-- CreateIndex
CREATE UNIQUE INDEX "requests_request_id_key" ON "requests"("request_id");

-- CreateIndex
CREATE INDEX "requests_employees_id_idx" ON "requests"("employees_id");

-- CreateIndex
CREATE INDEX "requests_owner_id_idx" ON "requests"("owner_id");

-- CreateIndex
CREATE INDEX "salepartners_userId_idx" ON "salepartners"("userId");

-- CreateIndex
CREATE INDEX "salepartners_territory_id_idx" ON "salepartners"("territory_id");

-- CreateIndex
CREATE INDEX "salepartners_created_by_admin_id_idx" ON "salepartners"("created_by_admin_id");

-- CreateIndex
CREATE UNIQUE INDEX "salesanalytics_analytics_id_key" ON "salesanalytics"("analytics_id");

-- CreateIndex
CREATE INDEX "salesanalytics_partner_id_idx" ON "salesanalytics"("partner_id");

-- CreateIndex
CREATE INDEX "salesanalytics_territory_id_idx" ON "salesanalytics"("territory_id");

-- CreateIndex
CREATE INDEX "services_org_id_idx" ON "services"("org_id");

-- CreateIndex
CREATE INDEX "services_owner_id_idx" ON "services"("owner_id");

-- CreateIndex
CREATE INDEX "services_owner_id_name_idx" ON "services"("owner_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_owner_id_key" ON "subscriptions"("owner_id");

-- CreateIndex
CREATE INDEX "subscriptions_org_id_idx" ON "subscriptions"("org_id");

-- CreateIndex
CREATE INDEX "subscriptions_planVersion_id_idx" ON "subscriptions"("planVersion_id");

-- CreateIndex
CREATE INDEX "subscriptions_plan_id_idx" ON "subscriptions"("plan_id");

-- CreateIndex
CREATE INDEX "subscriptions_referredByPartner_id_idx" ON "subscriptions"("referredByPartner_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptionplans_slug_key" ON "subscriptionplans"("slug");

-- CreateIndex
CREATE INDEX "subscriptionplans_canonicalSlug_idx" ON "subscriptionplans"("canonicalSlug");

-- CreateIndex
CREATE UNIQUE INDEX "supporttickets_ticket_id_key" ON "supporttickets"("ticket_id");

-- CreateIndex
CREATE INDEX "supporttickets_created_by_partner_id_idx" ON "supporttickets"("created_by_partner_id");

-- CreateIndex
CREATE INDEX "supporttickets_created_by_employee_id_idx" ON "supporttickets"("created_by_employee_id");

-- CreateIndex
CREATE INDEX "supporttickets_assigned_to_admin_id_idx" ON "supporttickets"("assigned_to_admin_id");

-- CreateIndex
CREATE INDEX "supporttickets_assigned_to_owner_id_idx" ON "supporttickets"("assigned_to_owner_id");

-- CreateIndex
CREATE INDEX "tasks_owner_id_idx" ON "tasks"("owner_id");

-- CreateIndex
CREATE INDEX "tasks_org_id_idx" ON "tasks"("org_id");

-- CreateIndex
CREATE INDEX "tasks_employee_idx" ON "tasks"("employee");

-- CreateIndex
CREATE INDEX "tasks_assignedBy_idx" ON "tasks"("assignedBy");

-- CreateIndex
CREATE INDEX "territories_parent_id_idx" ON "territories"("parent_id");

-- CreateIndex
CREATE INDEX "territories_delegated_lead_id_idx" ON "territories"("delegated_lead_id");

-- CreateIndex
CREATE INDEX "territories_assigned_partner_id_idx" ON "territories"("assigned_partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_isBlocked_idx" ON "users"("isBlocked");

-- CreateIndex
CREATE INDEX "users_addedBy_idx" ON "users"("addedBy");

-- CreateIndex
CREATE INDEX "users_businessOwnerId_idx" ON "users"("businessOwnerId");

-- CreateIndex
CREATE UNIQUE INDEX "workflows_workflow_id_key" ON "workflows"("workflow_id");

-- CreateIndex
CREATE INDEX "workflows_admin_id_idx" ON "workflows"("admin_id");

-- CreateIndex
CREATE INDEX "workflows_created_by_idx" ON "workflows"("created_by");

-- CreateIndex
CREATE INDEX "workflows_assigned_to_idx" ON "workflows"("assigned_to");

-- CreateIndex
CREATE INDEX "workflows_executedBy_idx" ON "workflows"("executedBy");

-- AddForeignKey
ALTER TABLE "accountings" ADD CONSTRAINT "accountings_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountings" ADD CONSTRAINT "accountings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountings" ADD CONSTRAINT "accountings_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aidatastores" ADD CONSTRAINT "aidatastores_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_bookingAttempt_id_fkey" FOREIGN KEY ("bookingAttempt_id") REFERENCES "nvbookingattempts"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_client_fkey" FOREIGN KEY ("client") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_customer_fkey" FOREIGN KEY ("customer") REFERENCES "customers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_employee_fkey" FOREIGN KEY ("employee") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_cancelledBy_fkey" FOREIGN KEY ("cancelledBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_approved_by_admin_id_fkey" FOREIGN KEY ("approved_by_admin_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendances" ADD CONSTRAINT "attendances_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendances" ADD CONSTRAINT "attendances_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_employee_fkey" FOREIGN KEY ("employee") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "businesshelpfeedbacks" ADD CONSTRAINT "businesshelpfeedbacks_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "businesssetups" ADD CONSTRAINT "businesssetups_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "businesssupportattachments" ADD CONSTRAINT "businesssupportattachments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "supporttickets"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "businesssupportattachments" ADD CONSTRAINT "businesssupportattachments_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_related_appointment_id_fkey" FOREIGN KEY ("related_appointment_id") REFERENCES "appointments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_related_owner_id_fkey" FOREIGN KEY ("related_owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_related_employee_id_fkey" FOREIGN KEY ("related_employee_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_caller_fkey" FOREIGN KEY ("caller") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_receiver_fkey" FOREIGN KEY ("receiver") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "chats"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chats" ADD CONSTRAINT "chats_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chats" ADD CONSTRAINT "chats_claimedBy_fkey" FOREIGN KEY ("claimedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chats" ADD CONSTRAINT "chats_lastMessage_fkey" FOREIGN KEY ("lastMessage") REFERENCES "messages"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deals" ADD CONSTRAINT "deals_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deals" ADD CONSTRAINT "deals_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "earnings" ADD CONSTRAINT "earnings_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "earnings" ADD CONSTRAINT "earnings_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "earnings" ADD CONSTRAINT "earnings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "earnings" ADD CONSTRAINT "earnings_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscriptionplans"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folders" ADD CONSTRAINT "folders_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freeslots" ADD CONSTRAINT "freeslots_employees_id_fkey" FOREIGN KEY ("employees_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freeslots" ADD CONSTRAINT "freeslots_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inboxes" ADD CONSTRAINT "inboxes_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "koraagentconversations" ADD CONSTRAINT "koraagentconversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "koragos" ADD CONSTRAINT "koragos_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "koragos" ADD CONSTRAINT "koragos_old_employee_id_fkey" FOREIGN KEY ("old_employee_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_converted_to_org_id_fkey" FOREIGN KEY ("converted_to_org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_territory_id_fkey" FOREIGN KEY ("territory_id") REFERENCES "territories"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_converted_to_customer_id_fkey" FOREIGN KEY ("converted_to_customer_id") REFERENCES "customers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaves" ADD CONSTRAINT "leaves_user_fkey" FOREIGN KEY ("user") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaves" ADD CONSTRAINT "leaves_reviewedBy_fkey" FOREIGN KEY ("reviewedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leavebalances" ADD CONSTRAINT "leavebalances_user_fkey" FOREIGN KEY ("user") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mails" ADD CONSTRAINT "mails_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mails" ADD CONSTRAINT "mails_from_fkey" FOREIGN KEY ("from") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "chats"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_fkey" FOREIGN KEY ("sender") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_replyTo_fkey" FOREIGN KEY ("replyTo") REFERENCES "messages"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobileappsettings" ADD CONSTRAINT "mobileappsettings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobilebugreports" ADD CONSTRAINT "mobilebugreports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobilebugreports" ADD CONSTRAINT "mobilebugreports_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobilefeedstates" ADD CONSTRAINT "mobilefeedstates_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobilefeedstates" ADD CONSTRAINT "mobilefeedstates_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_fkey" FOREIGN KEY ("recipient") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_sender_fkey" FOREIGN KEY ("sender") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvaccessrequests" ADD CONSTRAINT "nvaccessrequests_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvaccessrequests" ADD CONSTRAINT "nvaccessrequests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvaccessrequests" ADD CONSTRAINT "nvaccessrequests_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "nvservices"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvaccessrequests" ADD CONSTRAINT "nvaccessrequests_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "nvenvironments"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvactions" ADD CONSTRAINT "nvactions_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvactions" ADD CONSTRAINT "nvactions_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvactions" ADD CONSTRAINT "nvactions_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "nvconversations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvactions" ADD CONSTRAINT "nvactions_investigation_id_fkey" FOREIGN KEY ("investigation_id") REFERENCES "nvinvestigations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvapikeys" ADD CONSTRAINT "nvapikeys_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvapprovals" ADD CONSTRAINT "nvapprovals_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvapprovals" ADD CONSTRAINT "nvapprovals_requestedBy_id_fkey" FOREIGN KEY ("requestedBy_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvapprovals" ADD CONSTRAINT "nvapprovals_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "nvactions"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvapprovals" ADD CONSTRAINT "nvapprovals_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "nvworkflowruns"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvarticles" ADD CONSTRAINT "nvarticles_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvassessmentattempts" ADD CONSTRAINT "nvassessmentattempts_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "nvlearningassignments"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvassessmentattempts" ADD CONSTRAINT "nvassessmentattempts_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvassets" ADD CONSTRAINT "nvassets_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvassets" ADD CONSTRAINT "nvassets_uploadedBy_fkey" FOREIGN KEY ("uploadedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvaudiences" ADD CONSTRAINT "nvaudiences_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvaudits" ADD CONSTRAINT "nvaudits_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvauthsessions" ADD CONSTRAINT "nvauthsessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvautomations" ADD CONSTRAINT "nvautomations_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvautomations" ADD CONSTRAINT "nvautomations_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvautomationruns" ADD CONSTRAINT "nvautomationruns_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvautomationruns" ADD CONSTRAINT "nvautomationruns_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "nvdomainevents"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvautomationruns" ADD CONSTRAINT "nvautomationruns_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvbusinessrequests"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvautomationruns" ADD CONSTRAINT "nvautomationruns_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "nvautomations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvavailabilityrules" ADD CONSTRAINT "nvavailabilityrules_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvavailabilityrules" ADD CONSTRAINT "nvavailabilityrules_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbillingchanges" ADD CONSTRAINT "nvbillingchanges_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbillingchanges" ADD CONSTRAINT "nvbillingchanges_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbillingpolicies" ADD CONSTRAINT "nvbillingpolicies_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbillingpolicies" ADD CONSTRAINT "nvbillingpolicies_overageConsentBy_fkey" FOREIGN KEY ("overageConsentBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvblogposts" ADD CONSTRAINT "nvblogposts_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvblogposts" ADD CONSTRAINT "nvblogposts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbookingattempts" ADD CONSTRAINT "nvbookingattempts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbookingattempts" ADD CONSTRAINT "nvbookingattempts_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbookingattempts" ADD CONSTRAINT "nvbookingattempts_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbookingattempts" ADD CONSTRAINT "nvbookingattempts_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbookingattempts" ADD CONSTRAINT "nvbookingattempts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbookingattempts" ADD CONSTRAINT "nvbookingattempts_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbookingattempts" ADD CONSTRAINT "nvbookingattempts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "nvbusinesspayments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbookingattempts" ADD CONSTRAINT "nvbookingattempts_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "nvbusinessrequests"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbrandkits" ADD CONSTRAINT "nvbrandkits_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinessinvoices" ADD CONSTRAINT "nvbusinessinvoices_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinessinvoices" ADD CONSTRAINT "nvbusinessinvoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinessinvoices" ADD CONSTRAINT "nvbusinessinvoices_originalInvoice_id_fkey" FOREIGN KEY ("originalInvoice_id") REFERENCES "nvbusinessinvoices"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinessinvoices" ADD CONSTRAINT "nvbusinessinvoices_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinessknowledges" ADD CONSTRAINT "nvbusinessknowledges_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesspayments" ADD CONSTRAINT "nvbusinesspayments_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesspayments" ADD CONSTRAINT "nvbusinesspayments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesspayments" ADD CONSTRAINT "nvbusinesspayments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "nvbusinessinvoices"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesspayments" ADD CONSTRAINT "nvbusinesspayments_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesspayments" ADD CONSTRAINT "nvbusinesspayments_refundOf_fkey" FOREIGN KEY ("refundOf") REFERENCES "nvbusinesspayments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinessrequests" ADD CONSTRAINT "nvbusinessrequests_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinessrequests" ADD CONSTRAINT "nvbusinessrequests_requestedBy_fkey" FOREIGN KEY ("requestedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesssupporters" ADD CONSTRAINT "nvbusinesssupporters_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesssupporters" ADD CONSTRAINT "nvbusinesssupporters_publishedBy_fkey" FOREIGN KEY ("publishedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesssupporters" ADD CONSTRAINT "nvbusinesssupporters_updatedBy_fkey" FOREIGN KEY ("updatedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesstasks" ADD CONSTRAINT "nvbusinesstasks_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesstasks" ADD CONSTRAINT "nvbusinesstasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesstasks" ADD CONSTRAINT "nvbusinesstasks_claimedBy_fkey" FOREIGN KEY ("claimedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvbusinesstasks" ADD CONSTRAINT "nvbusinesstasks_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcalendarevents" ADD CONSTRAINT "nvcalendarevents_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcampaigns" ADD CONSTRAINT "nvcampaigns_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcampaigns" ADD CONSTRAINT "nvcampaigns_audience_id_fkey" FOREIGN KEY ("audience_id") REFERENCES "nvaudiences"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcampaigns" ADD CONSTRAINT "nvcampaigns_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcampaigns" ADD CONSTRAINT "nvcampaigns_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcandidates" ADD CONSTRAINT "nvcandidates_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "nvjobopenings"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcases" ADD CONSTRAINT "nvcases_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcases" ADD CONSTRAINT "nvcases_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcases" ADD CONSTRAINT "nvcases_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "nvincidents"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcases" ADD CONSTRAINT "nvcases_investigation_id_fkey" FOREIGN KEY ("investigation_id") REFERENCES "nvinvestigations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcases" ADD CONSTRAINT "nvcases_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcertificates" ADD CONSTRAINT "nvcertificates_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcertificates" ADD CONSTRAINT "nvcertificates_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "nvlearningassignments"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcertificates" ADD CONSTRAINT "nvcertificates_revokedBy_fkey" FOREIGN KEY ("revokedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvchangedrafts" ADD CONSTRAINT "nvchangedrafts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvchangedrafts" ADD CONSTRAINT "nvchangedrafts_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "nvservices"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvchannelconversations" ADD CONSTRAINT "nvchannelconversations_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvchannelconversations" ADD CONSTRAINT "nvchannelconversations_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvchannelconversations" ADD CONSTRAINT "nvchannelconversations_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcollections" ADD CONSTRAINT "nvcollections_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcollections" ADD CONSTRAINT "nvcollections_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcommissionrules" ADD CONSTRAINT "nvcommissionrules_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcontentgaps" ADD CONSTRAINT "nvcontentgaps_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "nvarticles"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcontracts" ADD CONSTRAINT "nvcontracts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvconversations" ADD CONSTRAINT "nvconversations_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvconversations" ADD CONSTRAINT "nvconversations_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "nvfolders"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvconversations" ADD CONSTRAINT "nvconversations_investigation_id_fkey" FOREIGN KEY ("investigation_id") REFERENCES "nvinvestigations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvconversations" ADD CONSTRAINT "nvconversations_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "nvactions"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcourseversions" ADD CONSTRAINT "nvcourseversions_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcreditrequests" ADD CONSTRAINT "nvcreditrequests_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "nvcases"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcreditrequests" ADD CONSTRAINT "nvcreditrequests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcreditrequests" ADD CONSTRAINT "nvcreditrequests_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcustomerdocs" ADD CONSTRAINT "nvcustomerdocs_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcustomerdocs" ADD CONSTRAINT "nvcustomerdocs_uploadedBy_fkey" FOREIGN KEY ("uploadedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcustomergroups" ADD CONSTRAINT "nvcustomergroups_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcustomerknowledges" ADD CONSTRAINT "nvcustomerknowledges_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcustomerknowledges" ADD CONSTRAINT "nvcustomerknowledges_verifiedBy_fkey" FOREIGN KEY ("verifiedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcustomernotes" ADD CONSTRAINT "nvcustomernotes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvcustomernotes" ADD CONSTRAINT "nvcustomernotes_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeliveryrequests" ADD CONSTRAINT "nvdeliveryrequests_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeliveryrequests" ADD CONSTRAINT "nvdeliveryrequests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeliveryrequests" ADD CONSTRAINT "nvdeliveryrequests_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "nvservices"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeliveryrequests" ADD CONSTRAINT "nvdeliveryrequests_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "nvenvironments"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeliveryrequests" ADD CONSTRAINT "nvdeliveryrequests_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "nvchangedrafts"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeliveryrequests" ADD CONSTRAINT "nvdeliveryrequests_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "nvreleases"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdepartments" ADD CONSTRAINT "nvdepartments_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "nvteammembers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdepartments" ADD CONSTRAINT "nvdepartments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "nvdepartments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeployments" ADD CONSTRAINT "nvdeployments_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "nvservices"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeployments" ADD CONSTRAINT "nvdeployments_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "nvreleases"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeployments" ADD CONSTRAINT "nvdeployments_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "nvenvironments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeployments" ADD CONSTRAINT "nvdeployments_deployedBy_fkey" FOREIGN KEY ("deployedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeployments" ADD CONSTRAINT "nvdeployments_rollbackOf_fkey" FOREIGN KEY ("rollbackOf") REFERENCES "nvdeployments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeskshifts" ADD CONSTRAINT "nvdeskshifts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeskshifts" ADD CONSTRAINT "nvdeskshifts_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeskshifts" ADD CONSTRAINT "nvdeskshifts_acceptedBy_fkey" FOREIGN KEY ("acceptedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeveloperarticlefeedbacks" ADD CONSTRAINT "nvdeveloperarticlefeedbacks_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeveloperarticlefeedbacks" ADD CONSTRAINT "nvdeveloperarticlefeedbacks_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "nvarticles"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdevelopercoachings" ADD CONSTRAINT "nvdevelopercoachings_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdevelopercoachings" ADD CONSTRAINT "nvdevelopercoachings_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdeveloperhelprequests" ADD CONSTRAINT "nvdeveloperhelprequests_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdiagnosticruns" ADD CONSTRAINT "nvdiagnosticruns_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "nvcases"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdiagnosticruns" ADD CONSTRAINT "nvdiagnosticruns_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdomains" ADD CONSTRAINT "nvdomains_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvdomainevents" ADD CONSTRAINT "nvdomainevents_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvemailcampaigns" ADD CONSTRAINT "nvemailcampaigns_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvemailcampaigns" ADD CONSTRAINT "nvemailcampaigns_audience_id_fkey" FOREIGN KEY ("audience_id") REFERENCES "nvaudiences"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvemailcampaigns" ADD CONSTRAINT "nvemailcampaigns_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "nvcampaigns"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvenvironments" ADD CONSTRAINT "nvenvironments_currentRelease_id_fkey" FOREIGN KEY ("currentRelease_id") REFERENCES "nvreleases"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvescalations" ADD CONSTRAINT "nvescalations_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvescalations" ADD CONSTRAINT "nvescalations_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "nvsupportconversations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvescalations" ADD CONSTRAINT "nvescalations_supportOwner_id_fkey" FOREIGN KEY ("supportOwner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvescalations" ADD CONSTRAINT "nvescalations_targetOwner_id_fkey" FOREIGN KEY ("targetOwner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvescalations" ADD CONSTRAINT "nvescalations_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvexpenses" ADD CONSTRAINT "nvexpenses_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvexpenses" ADD CONSTRAINT "nvexpenses_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "nvtransactions"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvexpenses" ADD CONSTRAINT "nvexpenses_approvedBy_fkey" FOREIGN KEY ("approvedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvexpenses" ADD CONSTRAINT "nvexpenses_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvfinanceperiods" ADD CONSTRAINT "nvfinanceperiods_closedBy_fkey" FOREIGN KEY ("closedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvfolders" ADD CONSTRAINT "nvfolders_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvincidents" ADD CONSTRAINT "nvincidents_commander_id_fkey" FOREIGN KEY ("commander_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvinvestigations" ADD CONSTRAINT "nvinvestigations_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "nvconversations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvinvestigations" ADD CONSTRAINT "nvinvestigations_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "nvcases"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvinvestigations" ADD CONSTRAINT "nvinvestigations_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvinvoices" ADD CONSTRAINT "nvinvoices_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvinvoices" ADD CONSTRAINT "nvinvoices_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvjobopenings" ADD CONSTRAINT "nvjobopenings_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "nvdepartments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvjobopenings" ADD CONSTRAINT "nvjobopenings_hiringManager_id_fkey" FOREIGN KEY ("hiringManager_id") REFERENCES "nvteammembers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvknowledges" ADD CONSTRAINT "nvknowledges_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "nvknowledgesources"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvknowledges" ADD CONSTRAINT "nvknowledges_addedBy_fkey" FOREIGN KEY ("addedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvknowledges" ADD CONSTRAINT "nvknowledges_reviewedBy_fkey" FOREIGN KEY ("reviewedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvknowledgesources" ADD CONSTRAINT "nvknowledgesources_addedBy_fkey" FOREIGN KEY ("addedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvleadactivities" ADD CONSTRAINT "nvleadactivities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvleadactivities" ADD CONSTRAINT "nvleadactivities_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvleadoffers" ADD CONSTRAINT "nvleadoffers_previous_id_fkey" FOREIGN KEY ("previous_id") REFERENCES "nvleadoffers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvleadoffers" ADD CONSTRAINT "nvleadoffers_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvleadoffers" ADD CONSTRAINT "nvleadoffers_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvleadoffers" ADD CONSTRAINT "nvleadoffers_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscriptionplans"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvleadoffers" ADD CONSTRAINT "nvleadoffers_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvlearningassignments" ADD CONSTRAINT "nvlearningassignments_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvlearningassignments" ADD CONSTRAINT "nvlearningassignments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "nvcourseversions"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvlearningassignments" ADD CONSTRAINT "nvlearningassignments_assignedBy_fkey" FOREIGN KEY ("assignedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvlearningassignments" ADD CONSTRAINT "nvlearningassignments_certificate_id_fkey" FOREIGN KEY ("certificate_id") REFERENCES "nvcertificates"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvliveevents" ADD CONSTRAINT "nvliveevents_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvlivesessions" ADD CONSTRAINT "nvlivesessions_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvlivesessions" ADD CONSTRAINT "nvlivesessions_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvlivesessions" ADD CONSTRAINT "nvlivesessions_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "nvincidents"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvmemberships" ADD CONSTRAINT "nvmemberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvmemberships" ADD CONSTRAINT "nvmemberships_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvmemberships" ADD CONSTRAINT "nvmemberships_invitedBy_fkey" FOREIGN KEY ("invitedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvofficedocs" ADD CONSTRAINT "nvofficedocs_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvofficedocs" ADD CONSTRAINT "nvofficedocs_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvofficedocs" ADD CONSTRAINT "nvofficedocs_lastEditedBy_fkey" FOREIGN KEY ("lastEditedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvonboardings" ADD CONSTRAINT "nvonboardings_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "nvteammembers"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvorgactivities" ADD CONSTRAINT "nvorgactivities_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvorgactivities" ADD CONSTRAINT "nvorgactivities_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvorganizations" ADD CONSTRAINT "nvorganizations_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvorganizations" ADD CONSTRAINT "nvorganizations_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscriptionplans"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvorganizations" ADD CONSTRAINT "nvorganizations_referredByPartner_id_fkey" FOREIGN KEY ("referredByPartner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvoutboxes" ADD CONSTRAINT "nvoutboxes_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvoutboxes" ADD CONSTRAINT "nvoutboxes_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpartnerportfolios" ADD CONSTRAINT "nvpartnerportfolios_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpartnerportfolios" ADD CONSTRAINT "nvpartnerportfolios_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpartnerportfolios" ADD CONSTRAINT "nvpartnerportfolios_primary_id_fkey" FOREIGN KEY ("primary_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpartnerportfolios" ADD CONSTRAINT "nvpartnerportfolios_secondary_id_fkey" FOREIGN KEY ("secondary_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpayouts" ADD CONSTRAINT "nvpayouts_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpayouts" ADD CONSTRAINT "nvpayouts_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "nvcommissionrules"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpayouts" ADD CONSTRAINT "nvpayouts_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpayouts" ADD CONSTRAINT "nvpayouts_approvedBy_fkey" FOREIGN KEY ("approvedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpayouts" ADD CONSTRAINT "nvpayouts_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "nvtransactions"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeopleassignments" ADD CONSTRAINT "nvpeopleassignments_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeopleassignments" ADD CONSTRAINT "nvpeopleassignments_grantedBy_fkey" FOREIGN KEY ("grantedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeoplecoachings" ADD CONSTRAINT "nvpeoplecoachings_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeoplecoachings" ADD CONSTRAINT "nvpeoplecoachings_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "nvteammembers"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeoplecoverages" ADD CONSTRAINT "nvpeoplecoverages_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeoplecoverages" ADD CONSTRAINT "nvpeoplecoverages_primary_id_fkey" FOREIGN KEY ("primary_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeoplecoverages" ADD CONSTRAINT "nvpeoplecoverages_backup_id_fkey" FOREIGN KEY ("backup_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeoplehelpfeedbacks" ADD CONSTRAINT "nvpeoplehelpfeedbacks_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeoplehelpfeedbacks" ADD CONSTRAINT "nvpeoplehelpfeedbacks_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "nvarticles"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeoplerequests" ADD CONSTRAINT "nvpeoplerequests_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeoplerequests" ADD CONSTRAINT "nvpeoplerequests_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "nvteammembers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpeoplerequests" ADD CONSTRAINT "nvpeoplerequests_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvperformancereviews" ADD CONSTRAINT "nvperformancereviews_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "nvteammembers"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvperformancereviews" ADD CONSTRAINT "nvperformancereviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpersonalmemories" ADD CONSTRAINT "nvpersonalmemories_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvportalchallenges" ADD CONSTRAINT "nvportalchallenges_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvportalchallenges" ADD CONSTRAINT "nvportalchallenges_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvprivacyrequests" ADD CONSTRAINT "nvprivacyrequests_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvprivacyrequests" ADD CONSTRAINT "nvprivacyrequests_handledBy_fkey" FOREIGN KEY ("handledBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvproducts" ADD CONSTRAINT "nvproducts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvproviderevents" ADD CONSTRAINT "nvproviderevents_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpurchaseorders" ADD CONSTRAINT "nvpurchaseorders_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpurchaseorders" ADD CONSTRAINT "nvpurchaseorders_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "nvsuppliers"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpurchaseorders" ADD CONSTRAINT "nvpurchaseorders_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvpurchaseorders" ADD CONSTRAINT "nvpurchaseorders_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvqualityreviews" ADD CONSTRAINT "nvqualityreviews_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "nvsupportconversations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvqualityreviews" ADD CONSTRAINT "nvqualityreviews_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvqualityreviews" ADD CONSTRAINT "nvqualityreviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvqueueitems" ADD CONSTRAINT "nvqueueitems_queue_id_fkey" FOREIGN KEY ("queue_id") REFERENCES "nvqueues"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvqueueitems" ADD CONSTRAINT "nvqueueitems_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "nvcases"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvqueueitems" ADD CONSTRAINT "nvqueueitems_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "nvsupportconversations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvqueueitems" ADD CONSTRAINT "nvqueueitems_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvqueueitems" ADD CONSTRAINT "nvqueueitems_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvqueueitems" ADD CONSTRAINT "nvqueueitems_offeredTo_fkey" FOREIGN KEY ("offeredTo") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvredirects" ADD CONSTRAINT "nvredirects_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvrefunds" ADD CONSTRAINT "nvrefunds_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "nvinvoices"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvrefunds" ADD CONSTRAINT "nvrefunds_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvrefunds" ADD CONSTRAINT "nvrefunds_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvrefunds" ADD CONSTRAINT "nvrefunds_requestedBy_fkey" FOREIGN KEY ("requestedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvreleases" ADD CONSTRAINT "nvreleases_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvreservationblocks" ADD CONSTRAINT "nvreservationblocks_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvreservationblocks" ADD CONSTRAINT "nvreservationblocks_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvreservationblocks" ADD CONSTRAINT "nvreservationblocks_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "nvbookingattempts"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvreservationblocks" ADD CONSTRAINT "nvreservationblocks_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsalesaccruals" ADD CONSTRAINT "nvsalesaccruals_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsalesaccruals" ADD CONSTRAINT "nvsalesaccruals_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsalesaccruals" ADD CONSTRAINT "nvsalesaccruals_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsalesaccruals" ADD CONSTRAINT "nvsalesaccruals_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "nvcommissionrules"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsalesaccruals" ADD CONSTRAINT "nvsalesaccruals_payout_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "nvpayouts"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsalespreferences" ADD CONSTRAINT "nvsalespreferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsalesrequests" ADD CONSTRAINT "nvsalesrequests_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvserviceownerships" ADD CONSTRAINT "nvserviceownerships_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "nvservices"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvserviceownerships" ADD CONSTRAINT "nvserviceownerships_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvserviceownerships" ADD CONSTRAINT "nvserviceownerships_primary_id_fkey" FOREIGN KEY ("primary_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsettings" ADD CONSTRAINT "nvsettings_lastUpdatedBy_fkey" FOREIGN KEY ("lastUpdatedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsiteorders" ADD CONSTRAINT "nvsiteorders_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsitepages" ADD CONSTRAINT "nvsitepages_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsiteproducts" ADD CONSTRAINT "nvsiteproducts_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsiteservices" ADD CONSTRAINT "nvsiteservices_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsocialaccounts" ADD CONSTRAINT "nvsocialaccounts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsocialposts" ADD CONSTRAINT "nvsocialposts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsocialposts" ADD CONSTRAINT "nvsocialposts_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "nvcampaigns"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsocialposts" ADD CONSTRAINT "nvsocialposts_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvstocks" ADD CONSTRAINT "nvstocks_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvstocks" ADD CONSTRAINT "nvstocks_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "nvproducts"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvstockmovements" ADD CONSTRAINT "nvstockmovements_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvstockmovements" ADD CONSTRAINT "nvstockmovements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "nvproducts"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvstockmovements" ADD CONSTRAINT "nvstockmovements_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsuppliers" ADD CONSTRAINT "nvsuppliers_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsupportconversations" ADD CONSTRAINT "nvsupportconversations_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsupportconversations" ADD CONSTRAINT "nvsupportconversations_queue_id_fkey" FOREIGN KEY ("queue_id") REFERENCES "nvqueues"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsupportconversations" ADD CONSTRAINT "nvsupportconversations_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsupportconversations" ADD CONSTRAINT "nvsupportconversations_escalation_id_fkey" FOREIGN KEY ("escalation_id") REFERENCES "nvescalations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvsupportconversations" ADD CONSTRAINT "nvsupportconversations_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "supporttickets"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtasks" ADD CONSTRAINT "nvtasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtasks" ADD CONSTRAINT "nvtasks_assignedBy_fkey" FOREIGN KEY ("assignedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtasks" ADD CONSTRAINT "nvtasks_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvteammembers" ADD CONSTRAINT "nvteammembers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvteammembers" ADD CONSTRAINT "nvteammembers_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "nvdepartments"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvteammembers" ADD CONSTRAINT "nvteammembers_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "nvroles"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvteammembers" ADD CONSTRAINT "nvteammembers_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "nvteammembers"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvteamprojects" ADD CONSTRAINT "nvteamprojects_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtenantaccesses" ADD CONSTRAINT "nvtenantaccesses_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtenantaccesses" ADD CONSTRAINT "nvtenantaccesses_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtenantaccesses" ADD CONSTRAINT "nvtenantaccesses_approvedBy_fkey" FOREIGN KEY ("approvedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtenantaccesses" ADD CONSTRAINT "nvtenantaccesses_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtenantaccesses" ADD CONSTRAINT "nvtenantaccesses_revokedBy_fkey" FOREIGN KEY ("revokedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtimecorrections" ADD CONSTRAINT "nvtimecorrections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtimecorrections" ADD CONSTRAINT "nvtimecorrections_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "nvtimeentries"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtimeentries" ADD CONSTRAINT "nvtimeentries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtimeentries" ADD CONSTRAINT "nvtimeentries_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtimeoffs" ADD CONSTRAINT "nvtimeoffs_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "nvteammembers"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtimeoffs" ADD CONSTRAINT "nvtimeoffs_decidedBy_fkey" FOREIGN KEY ("decidedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtimestates" ADD CONSTRAINT "nvtimestates_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtraces" ADD CONSTRAINT "nvtraces_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtraces" ADD CONSTRAINT "nvtraces_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "nvincidents"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtransactions" ADD CONSTRAINT "nvtransactions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "nvbankaccounts"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtransactions" ADD CONSTRAINT "nvtransactions_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "nvinvoices"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtransactions" ADD CONSTRAINT "nvtransactions_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "nvexpenses"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvtransactions" ADD CONSTRAINT "nvtransactions_payout_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "nvpayouts"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvusagecounters" ADD CONSTRAINT "nvusagecounters_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvusageevents" ADD CONSTRAINT "nvusageevents_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvusagerecords" ADD CONSTRAINT "nvusagerecords_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebhooks" ADD CONSTRAINT "nvwebhooks_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsites" ADD CONSTRAINT "nvwebsites_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsites" ADD CONSTRAINT "nvwebsites_brandKit_id_fkey" FOREIGN KEY ("brandKit_id") REFERENCES "nvbrandkits"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsites" ADD CONSTRAINT "nvwebsites_lastEditedBy_fkey" FOREIGN KEY ("lastEditedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitecomments" ADD CONSTRAINT "nvwebsitecomments_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitecomments" ADD CONSTRAINT "nvwebsitecomments_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitecomments" ADD CONSTRAINT "nvwebsitecomments_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "nvsitepages"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitecomments" ADD CONSTRAINT "nvwebsitecomments_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitemessages" ADD CONSTRAINT "nvwebsitemessages_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitemessages" ADD CONSTRAINT "nvwebsitemessages_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitemessages" ADD CONSTRAINT "nvwebsitemessages_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "nvsitepages"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitemessages" ADD CONSTRAINT "nvwebsitemessages_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "nvwebsiteproposals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsiteproposals" ADD CONSTRAINT "nvwebsiteproposals_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsiteproposals" ADD CONSTRAINT "nvwebsiteproposals_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsiteproposals" ADD CONSTRAINT "nvwebsiteproposals_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "nvsitepages"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsiteproposals" ADD CONSTRAINT "nvwebsiteproposals_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitereleases" ADD CONSTRAINT "nvwebsitereleases_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitereleases" ADD CONSTRAINT "nvwebsitereleases_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "nvwebsites"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvwebsitereleases" ADD CONSTRAINT "nvwebsitereleases_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvworkflowruns" ADD CONSTRAINT "nvworkflowruns_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvworkflowruns" ADD CONSTRAINT "nvworkflowruns_initiatedBy_fkey" FOREIGN KEY ("initiatedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nvworkflowruns" ADD CONSTRAINT "nvworkflowruns_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "nvapprovals"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownercustomfields" ADD CONSTRAINT "ownercustomfields_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownercustomfieldvalues" ADD CONSTRAINT "ownercustomfieldvalues_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownerdatajobs" ADD CONSTRAINT "ownerdatajobs_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownerprivacyrequests" ADD CONSTRAINT "ownerprivacyrequests_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownersettings" ADD CONSTRAINT "ownersettings_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownersettingsaudits" ADD CONSTRAINT "ownersettingsaudits_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platformsettings" ADD CONSTRAINT "platformsettings_lastUpdatedBy_fkey" FOREIGN KEY ("lastUpdatedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_employees_id_fkey" FOREIGN KEY ("employees_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salepartners" ADD CONSTRAINT "salepartners_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salepartners" ADD CONSTRAINT "salepartners_territory_id_fkey" FOREIGN KEY ("territory_id") REFERENCES "territories"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salepartners" ADD CONSTRAINT "salepartners_created_by_admin_id_fkey" FOREIGN KEY ("created_by_admin_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salesanalytics" ADD CONSTRAINT "salesanalytics_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salesanalytics" ADD CONSTRAINT "salesanalytics_territory_id_fkey" FOREIGN KEY ("territory_id") REFERENCES "territories"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_planVersion_id_fkey" FOREIGN KEY ("planVersion_id") REFERENCES "nvplanversions"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscriptionplans"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_referredByPartner_id_fkey" FOREIGN KEY ("referredByPartner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supporttickets" ADD CONSTRAINT "supporttickets_created_by_partner_id_fkey" FOREIGN KEY ("created_by_partner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supporttickets" ADD CONSTRAINT "supporttickets_created_by_employee_id_fkey" FOREIGN KEY ("created_by_employee_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supporttickets" ADD CONSTRAINT "supporttickets_assigned_to_admin_id_fkey" FOREIGN KEY ("assigned_to_admin_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supporttickets" ADD CONSTRAINT "supporttickets_assigned_to_owner_id_fkey" FOREIGN KEY ("assigned_to_owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "nvorganizations"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_employee_fkey" FOREIGN KEY ("employee") REFERENCES "users"("_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignedBy_fkey" FOREIGN KEY ("assignedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "territories" ADD CONSTRAINT "territories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "territories"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "territories" ADD CONSTRAINT "territories_delegated_lead_id_fkey" FOREIGN KEY ("delegated_lead_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "territories" ADD CONSTRAINT "territories_assigned_partner_id_fkey" FOREIGN KEY ("assigned_partner_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_addedBy_fkey" FOREIGN KEY ("addedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_businessOwnerId_fkey" FOREIGN KEY ("businessOwnerId") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_executedBy_fkey" FOREIGN KEY ("executedBy") REFERENCES "users"("_id") ON DELETE SET NULL ON UPDATE CASCADE;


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
