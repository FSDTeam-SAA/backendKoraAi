# HR dashboard API contract

Mount: `/api/v1/hr-experience`. All endpoints require the existing JWT `protect` middleware, an active `hr` / `head_of_people` membership and `people.read`. Writes additionally require `people.write`.

## People scopes

Declare purpose through `X-People-Purpose`. Grants use the `NvPeopleAssignment` model:

```json
{
  "actor_id": "USER_OBJECT_ID",
  "entityType": "member",
  "entity_id": "MEMBER_OBJECT_ID",
  "purposes": ["people_operations"],
  "fields": ["directory", "employment"],
  "expiresAt": "2026-12-01T00:00:00.000Z"
}
```

A platform administrator with `people.scope.administer` and fresh authentication manages these grants at `/api/v1/novya/team/people-assignments` using GET, POST and DELETE `/:id`. Grants expire within 90 days; DELETE expires a grant while retaining its record. HR membership itself cannot grant population access. Supported classes are `directory`, `employment`, `absence`, `performance`, `recruiting`, `learning`, `compensation` and `activity`. Grant the minimum classes/purposes required.

The UI declares `directory`, `people_operations`, `recruiting`, `absence_review` or `performance_review`; learning oversight uses `learning_compliance`. Existing `employment.hrOwner` links grant safe directory access for recognized people purposes and employment access for `people_operations` only. Confidential payroll identifiers, tax information, medical evidence, authentication secrets and raw audit payloads are excluded.

## Domain endpoints

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/context`, `/overview`, `/search` | Active role, scoped work projections and safe member search |
| GET | `/people`, `/people/:id?section=overview` | Directory fields only |
| GET | `/people/:id?section=employment` | Authorized employment subset, excluding payroll/tax data |
| GET | `/people/:id?section=compensation` | Purpose-bound employment terms; no bank/tax/ledger data |
| GET | `/people/:id?section=activity` | Safe people-domain event label/time projection |
| POST | `/people` | Separately delegated `people.create`; prepare workforce record without login provisioning |
| GET | `/departments`, `/roles` | Structure and business-role context limited by authorized members |
| GET | `/candidates`, `/candidates/:id`, `/jobs` | Recruiting grants and current purpose required; no AI score/ranking |
| POST | `/candidates/:id/notes` | Append attributable panel evidence |
| POST | `/candidates/:id/stage` | Fresh authentication, `people.recruiting.decide`, expected stage and human evidence required |
| GET | `/onboarding` | Scoped canonical journey/checklist projection; source dependencies retain ownership |
| GET / POST | `/absences` | Minimal authorized projection / pending absence submission |
| GET | `/reviews` | Purpose-bound canonical performance review records |
| GET / POST | `/people-requests` | Current user's proposals, linked to independent shared approvals |
| GET / POST | `/people-workflows` | Versioned template registry plus own runs / create scoped process draft |
| POST | `/people-workflows/:id/submit` | Revalidate assignment, claim draft, create canonical approval; duplicate submission conflicts |
| GET | `/learning/team` | `learn.oversight` plus learning-compliance population grants; no quiz answers or private behavior |
| GET | `/team` | Direct active HR-report directory and non-private tasks for Head of People |
| GET / POST | `/team/coverage` | Direct HR owners, separate backup and overlap validation |
| GET / POST | `/team/coaching` | Direct HR-report development goals with evidence references |
| PATCH | `/team/coaching/:id` | Complete/reopen a scoped coaching goal |
| GET | `/team/approvals` | `people.requests.review` plus current purpose/field scope |
| POST | `/team/approvals/:id/decision` | `people.requests.decide`, fresh authentication, scope and independent reviewer checks; records proposal decision without domain execution |

Candidate stage transitions use `expectedStage`, `stage` and `reason`. Applied -> Screen -> Interview -> Offer is supported with explicit human authority; rejection requires the same evidence and capability. Hired conversion is rejected until its separate accepted-offer and workforce-provisioning dependencies are verified.

Absence submission accepts `member_id`, `type`, `startDate` and `endDate`; it always creates a pending request. It never accepts a client-supplied approval flag. General lists omit medical reason and neutralize the sickness type. Existing canonical owner workflows remain responsible for leave policy, independent decision and downstream publication.

Example people proposal:

```json
{
  "member_id": "MEMBER_OBJECT_ID",
  "kind": "employment_change",
  "title": "Review proposed work pattern",
  "purpose": "people_operations",
  "description": "Describe the proposed terms, effective date, evidence and intended owner."
}
```

Kinds: `role_change`, `employment_change`, `compensation`, `access`, `document`, `other`. Approval is a review result, not evidence that employment/pay/access was applied. Access reviews remain with Admin / Security; Finance retains monetary execution.

## Shared workspace endpoints

`staffExperienceCore` supplies own context/preferences, private conversations/folders/chat, published knowledge, Office, assets/collections/brand kits, personal/attending Calendar events, internal threads, profile, own sessions/connections and personal privacy/support requests. The factory's new `allowMemory` option defaults to true for existing roles; HR passes false and blocks `/memory`. HR does not send employee records into persistent memory.

`hrTasks` supplies `/tasks`, `/tasks/week` and `/tasks/:id` with create/update, source, checklist, comments and history. Normal HR can assign only to self. Head of People can assign to active direct HR reports. Private tasks remain hidden. Completing a task never changes a linked people's canonical state.

Office/media file uploads require multipart form bodies; exports/downloads return their existing file payloads. The Postman collection includes an `/hr-experience` folder with 83 endpoint entries; use the body examples here and the shared workspace field contracts for mutations.

## Integration boundaries and acceptance

No provider credentials or production records were changed. Workforce fields and workflow records reuse canonical existing models. Effective-dated employment changes, signed-document evidence, candidate-to-employee conversion, statutory leave/balance decisions, restricted People Case handling, IAM execution and Finance execution are not manufactured by these HR projection/proposal endpoints: they require verified outcomes in their owning services. The UI preserves pending/error states rather than claiming these external outcomes completed.

A disposable preview is available via `scripts/previewHr.js`. The production backend does not start or seed this fixture automatically.

Validation: `node --test tests/hr-experience.test.js tests/developer-experience.test.js tests/support-experience.test.js` passed 53 integration tests with isolated MongoDB replica sets. Browser visual acceptance remains outstanding because browser access was unavailable in the implementation session.
