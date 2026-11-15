# NOVYA Sales Partner APIs

The web dashboard uses `/api/v1/sales-experience`. These routes require a valid bearer token, an active staff membership with the `sales_partner` or `sales_lead` role, and `sales.read`. Writes also require `sales.write`. A Team Lead requires `sales.team`; query parameters cannot widen that scope. Existing Admin and Business Owner contracts remain mounted.

## Route groups

| Group | Operations |
| --- | --- |
| Context and overview | `GET /context`, `/overview`; `?team=true` is restricted to direct-team leadership |
| Leads | List/create/detail/update, notes, assignment, offer revisions/review/send/outcome, explicit conversion |
| Shared Pool | `GET /pool`, `POST /pool/:id/claim`; territory and capacity checks run transactionally |
| Prospect discovery | `POST /prospects/search`; Google Places results are filtered against assigned postal areas and require review before capture |
| Organizations | Commercial list/detail with source Leads, contracts and commission evidence; no tenant End Customer access |
| Tasks | Personal or permitted team lists, create, lifecycle/history, private-task protection and linked Lead ownership checks |
| Territory and team | Assigned/delegated territories, bounded sub-territory creation, direct-report views and coaching |
| Commissions | Read-only accrual, payout, source Earning and assigned rule projections; disputes use `/requests` |
| Assistant | Owner-scoped conversations, folders and personal Brain; URL/file imports; controlled `/runs` preview/confirm/cancel |
| Office | Staff-owned/shared files, revision-checked saves, versions/restore, sharing, DOCX/XLSX/PPTX exports and bounded imports |
| Media | Scoped assets, authenticated content/downloads, uploads/replacement versions, collections, approved brand kits |
| Communication | Staff-only `/threads`, recipients/replies and personal calendar CRUD; existing Gmail/OAuth endpoints handle personal email |
| Personal account | Preferences, profile, login sessions/revocation, safe connected-account metadata/disconnect; existing MFA/password routes are reused |

Mutation errors use the existing application error envelope. Office saves require the current `revision`; stale revisions return `409`. Lead conversion requires an `operationId`, preserves the Lead and creates or links one canonical Organization. Workflow previews produce no domain changes; confirmation is transactional and cannot execute the same run twice.

Offers require a recorded independent commercial approval before sending. Sending uses the signed-in user's connected work email, a verified preview and an operation ID. An uncertain provider response remains uncertain and does not trigger an automatic resend. Sales cannot approve its own offer or alter commission policy.

`invoice.paid` mirrors the existing verified plan commission into `NvSalesAccrual`, linked to the source Earning and invoice. Settlement views read that Earning's current status. This does not introduce a second payout engine or change approved commission rates.

## Runtime configuration

- Use the existing MongoDB/JWT configuration. Transactions require a MongoDB replica set, including Atlas.
- Lead discovery needs `GOOGLE_PLACES_API_KEY` with Places access. See the [official Text Search documentation](https://developers.google.com/maps/documentation/places/web-service/text-search).
- Personal email needs the application's existing Gmail OAuth credentials and an authorized connection for the signed-in staff member. AI drafting uses the existing Kora provider configuration.
- Asset files are stored under `uploads/sales-assets` with opaque storage keys. Mount this path on persistent private storage in a deployment; content is served through authenticated routes.
- Approved brand kits, published learning, commission rules, delegated territories and team reporting lines remain managed through existing authorized processes.

## Account provisioning and legacy membership

`node scripts/provisionSalesPartner.js` reads a JSON object with `email`, `name` and `password` from hidden stdin. It defaults to a dry run. Add `--apply` only for an explicitly authorized account. It hashes the password, verifies role constraints, creates an active membership transactionally and writes an audit record. It does not overwrite an existing conflicting account. Never place passwords in command arguments or checked-in files.

`node scripts/migrateSalesMemberships.js` reports legacy `sale_partner` accounts missing staff membership. Its `--apply` mode creates missing memberships only. It does not rewrite an existing membership or broaden permissions. Review the dry run before applying it to a deployment.

Invited staff can activate through `POST /auth/activate-sales` using their temporary credentials. There is no public Sales role-selection signup.

## Validation

`npm test` runs the shared backend suite with isolated test databases. The Sales integration tests cover assignment/team boundaries, private Tasks and Brain, Office revision conflicts, conversion replay, workflow single execution, personal preference whitelists, internal Inbox boundaries, coaching scope, collection sharing/revocation and tracked login session revocation. Office tests verify real Office ZIP containers and formula-like text handling.

Live OAuth delivery, external calendar synchronization, Places results, AI responses and financial settlement require the corresponding configured integration environment. Unit/integration tests do not certify those external services. The separate NOVYA Go native client is outside this Next.js dashboard repository.
