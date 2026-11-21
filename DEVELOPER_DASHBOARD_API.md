# Developer dashboard API

Mount: `/api/v1/dev-experience`. Authentication uses the existing JWT `protect` middleware. Active Developer/Developer Team Lead membership and `devops.read` are required; writes additionally require `devops.write`. Leads see only Developer roles reporting directly to their membership.

## Shared personal APIs

The role-scoped `staffExperienceCore` supplies context, preferences, conversations/chat, folders, personal memory/imports, published knowledge, Office, assets/collections/brand kits, Calendar, internal Inbox, profile, sessions, connections and personal requests. Developer investigations and action proposals are supplied by `developerAssistant.js`. Personal Assistant and Brain records remain private from team leads.

## Engineering APIs

| Area | Endpoints |
| --- | --- |
| Summary/search | `GET /overview`, `/hub/overview`, `/search?q=` |
| Services | `GET /services`, `/services/:id` (also `/systems`) |
| Incidents | `GET/POST /incidents`, `GET/PATCH /incidents/:id`, `POST /incidents/:id/state`, `/timeline`, `/postmortem` |
| Observability | `GET /observability?from=`, `/traces/:id`; last 24 hours by default, maximum 31-day window; masked output |
| Environments | `GET /environments`, `/environments/:id`; config values omitted, protected references only |
| Releases | `GET /releases`, `/releases/:id` |
| Deployments | `GET /deployments`, `/deployments/:id`, `POST /deployments/request` |
| Code Studio | `GET /code/workspaces`, `POST /code/changes`, `GET/PATCH /code/changes/:id`, `POST /code/changes/:id/review`, `/checks`, `GET /code/previews/:id` |
| Temporary access | `GET/POST /access-requests` |
| Tasks | `GET/POST /tasks`, `GET/PATCH /tasks/:id`, `GET /tasks/week` (lead); personal and direct-team scope |
| Workflows | `GET /workflows`, `GET/POST /runs`, `GET /runs/:id`, `POST /runs/:id/confirm` |
| Help | published `/help/articles`, `/help/articles/:id`, `/help/overview`; private `GET/POST /help/requests`; `POST /help/articles/:id/feedback` |
| Direct team | `/team/overview`, `/members`, `/members/:id`, `/assignments`, `GET/POST /projects`, `PATCH /projects/:id`, `GET/POST /services`, `GET /services/:id`, `/performance`, `POST /coaching`, `GET/PUT /preferences`, `/access`, `POST /access/:id/decide` |

Service scope derives from `NvService.owner_ids` and `NvServiceOwnership`. Environment metadata requires associated `service_ids` or explicit `owner_ids`. Releases use `service_ids`; deployments use `service_id`. Existing unassigned records are not silently exposed; an administrator must populate ownership references.

## Approval and lifecycle rules

- Incidents follow explicit lifecycle transitions. Resolution requires root cause and recovery evidence; closing requires a postmortem. Alert clearing and task completion do not resolve an incident.
- Code edits require the current revision and invalidate prior review. A lead can independently review direct-team changes; self-approval is denied.
- CI checks are unavailable until a canonical provider is connected. No test result, preview or deployment outcome is fabricated.
- Delivery requests require exact service/environment, artifact, purpose/blast radius and rollback strategy. They create `NvApproval` records visible in the existing Admin approval queue. Approval only records the decision; CI/CD execution remains separate.
- Access requests require a purpose and an expiry within seven days. Default leads have no access-approval capability. An explicitly delegated `devops.approve` capability plus fresh authentication enables direct-team decisions; self-approval is denied. Approval is distinct from provider activation.
- Production execution remains behind the existing Admin/CI `devops.deploy` boundary.

## Run and verify

```powershell
# Start API without processing queued automations during local UI review
$env:NOVYA_WORKERS_ENABLED='0'
npm run dev

# Provision one ordinary Developer (never modifies existing accounts or emails users)
node scripts/provisionDeveloper.js --apply
node scripts/verifyDeveloperLogin.js

# Isolated regressions
node --test tests/developer-experience.test.js tests/support-experience.test.js tests/security-boundaries.test.js tests/domain-lifecycles.test.js tests/novya-contract.test.js
```

`tests/fixtures/developer-preview.js` launches a disposable in-memory sample API on port 5006. It never reads the application's `.env` or writes to the configured application database. It is for UI review only, and its local accounts/data disappear when stopped.

Real Git/CI, observability ingestion, provider permission activation and mobile deployment must be configured and separately verified before claiming live execution.
