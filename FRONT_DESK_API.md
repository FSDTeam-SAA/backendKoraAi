# Front Desk API

Authenticated base: `/api/v1/front-desk`. Send the existing bearer token and `X-Organization-Id` header. `/memberships` discovers only existing active relationships; it does not accept a requested role. Every other route resolves organization membership and `desk.operate` again. An active shift restricts data to that station's location. An unlocked individual shift is required for mutations.

| Route | Purpose |
|---|---|
| GET `/memberships` | Eligible organizations and granted locations |
| GET `/context` | Operator, role, capabilities, locations, catalog, staff and own shift |
| GET `/records/:kind/:id` | Direct permission-checked canonical detail |
| GET/POST `/appointments` | Bounded Calendar projection / atomic staff booking |
| POST `/appointments/:id/reschedule` | Same-record atomic reservation move |
| POST `/appointments/:id/state` | Confirmed valid lifecycle change; release capacity on cancellation/no-show |
| GET/POST `/customers` | Reduced customer projection / contact creation |
| PATCH `/customers/:id` | Allowed contact/preferences/notes correction |
| GET `/customers/:id/appointments` | Permitted canonical service history |
| GET/POST `/tasks` | Shared station and individually assigned work |
| GET `/tasks/:id/detail` | Canonical checklist and priority |
| POST `/tasks/:id/checklist` | Assigned operator's revision-checked checklist change |
| POST `/tasks/:id/action` | Claim, handoff, state change or attributed note |
| GET/POST `/workflows` | Reception template catalog/runs and guided process start |
| POST `/workflows/:id/action` | Note, cancellation, owner Request or verified canonical completion |
| GET/POST `/documents` | Explicitly desk-visible Office documents / draft creation |
| PATCH `/documents/:id` | Revisioned draft edit with previous content preserved |
| GET `/invoices` | Permitted-location canonical customer invoices |
| GET/POST `/expenses` | Reception-visible drafts / reviewed draft capture |
| POST `/receipts` | One PDF/PNG/JPEG file, max 5 MB; signature validation and protected storage |
| GET `/receipts/:id` | Authorized receipt attachment download; no public URL |
| GET `/threads` | Explicitly shared reception chats only |
| GET/POST `/threads/:id/messages` | Authorized thread read / confirmed operator message |
| GET/POST `/email` | Shared reception mailbox records / reviewed customer email send |
| POST `/kora` | Existing AI provider with allowed sources, or truthful source-summary fallback |

Existing `/business/desk` routes own shifts. Start requires a fresh login and permitted location. Lock blocks station reads/writes. Prepare records shared work IDs and notes. Close requires an explicit disposition confirmation and makes the handover Ready. A separately authenticated next operator accepts at the same station; a later shift close archives accepted handover context. Personal Kora context and private drafts are not transferred.

Existing `/business/finance/invoices` endpoints own invoice creation, issuing and cash settlement. Front Desk cannot set tax rates, custom prices, bank accounts, refunds or manual paid state. Cash settlement requires exact amount, receipt evidence, operation ID, fresh authentication and a transaction. Payment and appointment states remain independent.

Booking creation requires a stable `operationId`; the same payload replays its original result, while changed payloads conflict. Minute reservation uniqueness rejects races. Updates send `revision` matching canonical `__v`. Task completion checks required checklist/dependency outcomes. Workflow completion checks the actual returned source record/state; owner Requests are not self-approved.

Database deployment requires transactions (MongoDB replica set). Existing active-shift duplicates must be resolved before building the two partial unique station/operator indexes. Historical data must have explicit organization/location scope; no broad owner fallbacks are used for reception projections.

Configuration: `FRONT_DESK_DASHBOARD_URL` adds a production frontend origin to CORS; localhost:3007 is included. Authentication, SMTP and Kora provider configuration reuse the backend's existing environment. Do not enable public registration for reception staff.

Validation: `node --test tests/front-desk.test.js tests/business-reschedule.test.js tests/business-schedule.test.js tests/business-operations.test.js` uses a disposable database. `scripts/previewFrontDesk.js` provides synthetic local preview data only.

Reception email sender configuration: `FRONT_DESK_MAILBOX_BY_ORG_JSON` maps an organization ID to its verified reception email address (for example `{"organizationObjectId":"reception@example.com"}`). The SMTP account must be authorized to send as that address. Without this explicit mapping the server preserves the message as a failed draft.
