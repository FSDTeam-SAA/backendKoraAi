# KoraAI Backend API Testing Flow

This document is a complete Postman testing guide for the current backend codebase. It is written so a developer or QA engineer can start the server, configure Postman, create the required test data, and test every mounted API module from beginning to end.

Current API base path:

```http
http://localhost:5000/api/v1
```

Server health check:

```http
GET http://localhost:5000/
```

Expected response:

```text
Server is running...!!
```

## 1. Pre-Test Setup

### 1.1 Install and Run

From the backend project root:

```bash
npm install
npm run dev
```

The server uses `PORT` from `.env`; if not set, it runs on port `5000`.

### 1.2 Required Environment Variables

Before testing, confirm `.env` contains at least:

```env
PORT=5000
MONGO_DB_URL=your_mongodb_connection_string
JWT_ACCESS_SECRET=your_access_secret
JWT_REFRESH_SECRET=your_refresh_secret
```

Features that send email, upload files, or call AI services also need their related credentials configured. If those credentials are missing, the database part of a request may still work, but delivery/upload/AI behavior can fail.

### 1.3 Postman Collection Variables

Create these collection variables:

| Variable | Example | Purpose |
| --- | --- | --- |
| `base_url` | `http://localhost:5000/api/v1` | API root |
| `ownerEmail` | `owner.qa@example.com` | Business owner email |
| `ownerPassword` | `Password123` | Business owner password |
| `businessOwnerToken` | empty | Business owner access token |
| `businessOwnerId` | empty | Business owner user ID |
| `employeeEmail` | `employee.qa@example.com` | Employee email |
| `employeePassword` | `Password123` | Employee password |
| `employeeToken` | empty | Employee access token |
| `employeeUserId` | empty | Employee `User` ID |
| `adminToken` | empty | Seeded admin access token |
| `adminUserId` | empty | Seeded admin user ID |
| `partnerToken` | empty | Sales partner access token |
| `partnerUserId` | empty | Sales partner user ID |
| `customerId` | empty | Customer ID |
| `leadId` | empty | Lead ID |
| `dealId` | empty | Deal ID |
| `territoryId` | empty | Territory ID |
| `employeeProfileId` | empty | `Employee` model record ID |
| `appointmentId` | empty | Appointment ID |
| `calendarEventId` | empty | Calendar event ID |
| `chatId` | empty | Chat ID |
| `messageId` | empty | Message ID |
| `folderId` | empty | Folder ID |
| `mailId` | empty | Mail ID |
| `callId` | empty | Call ID |
| `leaveId` | empty | Leave ID |
| `notificationId` | empty | Notification ID |
| `invoiceId` | empty | Accounting transaction ID |
| `supportTicketId` | empty | Support ticket ID |
| `requestId` | empty | Employee request ID |
| `approvalId` | empty | Approval ID |
| `workflowId` | empty | Workflow ID |
| `aiDataId` | empty | AI data ID |

For protected requests, use:

```http
Authorization: Bearer {{businessOwnerToken}}
```

Switch to `{{employeeToken}}`, `{{adminToken}}`, or `{{partnerToken}}` depending on the role being tested.

### 1.4 Standard Response Shape

Most controllers return:

```json
{
  "success": true,
  "message": "Operation message",
  "data": {}
}
```

Errors are returned through the global error handler with a status code and message.

## 2. Current Code Notes QA Must Know

1. `/api/v1` is the active route prefix.
2. `mainroute/index.js` mounts `/appointment` and `/appointments` to the same `route/appointment.route.js` file.
3. `route/appointmentdashboard.route.js` exists and is imported, but is not mounted in `mainroute/index.js`. Its dashboard-style endpoints are not reachable unless the router is mounted.
4. Public `/auth/register` only creates `business_owner` users. It rejects any other role.
5. `/auth/add-employee` creates employee users and requires a business owner token.
6. `/auth/add-sales-partner` creates sales partner users and requires an admin token.
7. There is no public admin registration endpoint. Create an admin directly in MongoDB or promote a user in the database before testing admin-only flows.
8. `/auth/logout` is routed without `protect`, but the controller expects `req.user`. In the current code it returns `401 Unauthorized` unless the route is updated to use `protect`.
9. Some mounted route files use role guards such as `isAdmin`, `isBusinessOwner`, `isSalePartner`, `isAdminOrPartner`, and `isOwnerOrEmployee` without first calling `protect`. Those guards need `req.user`, so they will fail with `403 Access denied` in the current code even if a Bearer token is sent. The affected modules are called out below.

## 3. Recommended End-to-End Test Order

Run the backend in this order:

1. Health check.
2. Business owner auth flow.
3. Employee creation and login.
4. User profile.
5. Employee work, attendance, leave.
6. Chat, message, folder, mail, call, notification.
7. AI data.
8. Seed admin and sales partner users.
9. Admin, partner, CRM, territories, customers, leads, deals.
10. Employees module.
11. Appointments and calendar.
12. Accounting, earnings, analytics, support, requests, approvals, workflows.
13. Kora Go and Kora Assistant.
14. Negative and authorization tests.

## 4. Auth Flow

### 4.1 Register Business Owner

```http
POST {{base_url}}/auth/register
Content-Type: application/json
```

Body:

```json
{
  "name": "Business Owner QA",
  "email": "{{ownerEmail}}",
  "password": "{{ownerPassword}}",
  "confirmPassword": "{{ownerPassword}}",
  "phoneNumber": "+15550000001"
}
```

Expected:

- Status `201`
- `data.role` is `business_owner`
- `data.otp` is returned for development testing

Save the OTP for email verification.

### 4.2 Verify Business Owner Email

```http
POST {{base_url}}/auth/verify-email
Content-Type: application/json
```

Body:

```json
{
  "email": "{{ownerEmail}}",
  "otp": "OTP_FROM_REGISTER"
}
```

Expected:

- Status `200`
- Message: `Email verified successfully`

### 4.3 Login Business Owner

```http
POST {{base_url}}/auth/login
Content-Type: application/json
```

Body:

```json
{
  "email": "{{ownerEmail}}",
  "password": "{{ownerPassword}}"
}
```

Expected:

- Status `200`
- Response includes `_id`, `role`, `accessToken`, and `refreshToken`

Postman test script:

```javascript
const res = pm.response.json();
pm.collectionVariables.set("businessOwnerToken", res.data.accessToken);
pm.collectionVariables.set("businessOwnerId", res.data._id);
```

### 4.4 Forgot Password

```http
POST {{base_url}}/auth/forget-password
Content-Type: application/json
```

Body:

```json
{
  "email": "{{ownerEmail}}"
}
```

Expected:

- Status `200`
- `data.otp` is returned for development testing

### 4.5 Verify Reset OTP

```http
POST {{base_url}}/auth/verify-reset-otp
Content-Type: application/json
```

Body:

```json
{
  "email": "{{ownerEmail}}",
  "otp": "OTP_FROM_FORGET_PASSWORD"
}
```

Expected:

- Status `200`
- `data.resetOtpVerified` is `true`

### 4.6 Reset Password

```http
POST {{base_url}}/auth/reset-password
Content-Type: application/json
```

Body:

```json
{
  "email": "{{ownerEmail}}",
  "otp": "OTP_FROM_FORGET_PASSWORD",
  "password": "Password456",
  "confirmPassword": "Password456"
}
```

Expected:

- Status `200`
- Login succeeds with `Password456`
- Update `ownerPassword` if you continue with the new password

### 4.7 Add Employee

Use:

```http
Authorization: Bearer {{businessOwnerToken}}
```

```http
POST {{base_url}}/auth/add-employee
Content-Type: application/json
```

Body:

```json
{
  "name": "Employee QA",
  "email": "{{employeeEmail}}",
  "password": "{{employeePassword}}",
  "confirmPassword": "{{employeePassword}}",
  "phoneNumber": "+15550000002"
}
```

Expected:

- Status `201`
- `data.role` is `employee`
- `data.otp` is returned

### 4.8 Verify Employee Email

```http
POST {{base_url}}/auth/verify-email
Content-Type: application/json
```

Body:

```json
{
  "email": "{{employeeEmail}}",
  "otp": "OTP_FROM_ADD_EMPLOYEE"
}
```

Expected:

- Status `200`

### 4.9 Login Employee

```http
POST {{base_url}}/auth/login
Content-Type: application/json
```

Body:

```json
{
  "email": "{{employeeEmail}}",
  "password": "{{employeePassword}}"
}
```

Expected:

- Status `200`
- `data.role` is `employee`

Postman test script:

```javascript
const res = pm.response.json();
pm.collectionVariables.set("employeeToken", res.data.accessToken);
pm.collectionVariables.set("employeeUserId", res.data._id);
```

### 4.10 Add Sales Partner

Prerequisite: a valid admin user and `{{adminToken}}`.

```http
POST {{base_url}}/auth/add-sales-partner
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "name": "Sales Partner QA",
  "email": "partner.qa@example.com",
  "password": "Password123",
  "confirmPassword": "Password123",
  "phoneNumber": "+15550000003"
}
```

Expected:

- Status `201`
- `data.role` is `sale_partner`
- Verify this user with `/auth/verify-email`, then log in and save `partnerToken` and `partnerUserId`

### 4.11 Logout

Current-code note: this route is missing `protect`, so it currently returns `401 Unauthorized`.

```http
POST {{base_url}}/auth/logout
Authorization: Bearer {{businessOwnerToken}}
```

Expected after route is fixed:

- Status `200`
- User refresh token is cleared

## 5. User Profile Flow

Use any logged-in user token.

### 5.1 Get Profile

```http
GET {{base_url}}/user/profile
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`
- Returns name, email, phone, role, service, and profile image info

### 5.2 Update Profile

Use `form-data`.

```http
PUT {{base_url}}/user/profile
Authorization: Bearer {{businessOwnerToken}}
```

Form-data:

| Key | Type | Value |
| --- | --- | --- |
| `name` | Text | `Business Owner QA Updated` |
| `phoneNumber` | Text | `+15550000999` |
| `service` | Text | `Residential` |
| `profileImage` | File | optional image |

Allowed `service` values:

- `Residential`
- `Retail`
- `Commercial Spa Service`
- `Vacation rental`
- `Religious Institution`
- `Health Clubs & Fitness Center`
- `Professional Sports Teams`
- `Manufacture Warranty`
- `Insurance Repair`

Expected:

- Status `200`
- Updated fields are returned

### 5.3 Change Password

```http
PUT {{base_url}}/user/change-password
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "currentPassword": "Password456",
  "newPassword": "Password789",
  "confirmNewPassword": "Password789"
}
```

Expected:

- Status `200`
- Old password fails
- New password succeeds

## 6. Employee Work Flow

Use:

```http
Authorization: Bearer {{employeeToken}}
```

### 6.1 Check In

```http
POST {{base_url}}/work/attendance
Content-Type: application/json
```

Body:

```json
{
  "action": "check-in"
}
```

Expected:

- Status `200`
- Message: `Checked in successfully`

Rules:

- Employee role only
- Check-in is allowed between the controller's configured working hours
- Duplicate active check-in returns an error

### 6.2 Get Attendance Summary

```http
GET {{base_url}}/work/attendance
```

Expected:

- Status `200`
- Returns today's attendance and summary

### 6.3 Get All Attendance Records

```http
GET {{base_url}}/work/attendance/all
```

Expected:

- Status `200`

### 6.4 Check Out

```http
POST {{base_url}}/work/attendance
Content-Type: application/json
```

Body:

```json
{
  "action": "check-out"
}
```

Expected:

- Status `200`
- Message: `Checked out successfully`

### 6.5 Create Leave Request

Use `form-data`.

```http
POST {{base_url}}/work/leave
```

Form-data:

| Key | Type | Value |
| --- | --- | --- |
| `startDate` | Text | `2026-05-20` |
| `endDate` | Text | `2026-05-21` |
| `leaveType` | Text | `Casual Leave` |
| `reason` | Text | `Family appointment` |
| `attachments` | File | optional, max 5 |

Allowed leave types:

- `Casual Leave`
- `Sick Leave`
- `Leave Without Pay`

Expected:

- Status `201`
- Save `data._id` as `leaveId`

### 6.6 Get My Leaves

```http
GET {{base_url}}/work/leave
```

Expected:

- Status `200`

### 6.7 Get Leave By ID

```http
GET {{base_url}}/work/leave/{{leaveId}}
```

Expected:

- Status `200`

### 6.8 Approve or Reject Leave

Current code allows employees through this route, although the action is reviewer-like.

```http
PUT {{base_url}}/work/leave/{{leaveId}}/action
Content-Type: application/json
```

Body:

```json
{
  "status": "Approved",
  "reviewNote": "Approved during QA"
}
```

Expected:

- Status `200`
- `status` must be `Approved` or `Rejected`

### 6.9 Get Leave Balance

```http
GET {{base_url}}/work/leave-balance
```

Expected:

- Status `200`

## 7. Chat and Message Flow

Use two verified users. In this guide, the business owner sends messages to the employee.

### 7.1 Open Conversation

```http
POST {{base_url}}/chat/open-conversation
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "userId": "{{employeeUserId}}"
}
```

Expected:

- Status `200`
- Save `data.chat._id` as `chatId`

### 7.2 Get My Chats

```http
GET {{base_url}}/chat?searchTerm=Employee
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 7.3 Send Message

Use `form-data`.

```http
POST {{base_url}}/message/send
Authorization: Bearer {{businessOwnerToken}}
```

Form-data:

| Key | Type | Value |
| --- | --- | --- |
| `chatId` | Text | `{{chatId}}` |
| `text` | Text | `Hello from Postman` |
| `replyTo` | Text | optional message ID |
| `files` | File | optional, max 5 |

Expected:

- Status `201`
- Save `data._id` as `messageId`

### 7.4 Mark Chat Messages As Read

```http
PUT {{base_url}}/message/{{chatId}}/read
Authorization: Bearer {{employeeToken}}
```

Expected:

- Status `200`

### 7.5 Edit Message

```http
PUT {{base_url}}/message/{{messageId}}/edit
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "text": "Edited message from Postman"
}
```

Expected:

- Status `200`
- Only the sender can edit

### 7.6 Delete Message For Me

```http
PUT {{base_url}}/message/{{messageId}}/delete-for-me
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 7.7 Delete Message For Everyone

Create a new message first, then:

```http
PUT {{base_url}}/message/{{messageId}}/delete-for-everyone
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`
- Only the sender can delete for everyone

## 8. Folder Flow

### 8.1 Create Folder

```http
POST {{base_url}}/folder
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "name": "Important Chats"
}
```

Expected:

- Status `201`
- Save `data._id` as `folderId`

### 8.2 Get My Folders

```http
GET {{base_url}}/folder
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 8.3 Rename Folder

```http
PUT {{base_url}}/folder/{{folderId}}
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "name": "Priority Chats"
}
```

Expected:

- Status `200`

### 8.4 Add Chat To Folder

```http
POST {{base_url}}/folder/{{folderId}}/chats
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "chatId": "{{chatId}}"
}
```

Expected:

- Status `200`

### 8.5 Get Folder Chats

```http
GET {{base_url}}/folder/{{folderId}}/chats
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 8.6 Remove Chat From Folder

```http
DELETE {{base_url}}/folder/{{folderId}}/chats/{{chatId}}
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 8.7 Delete Folder

```http
DELETE {{base_url}}/folder/{{folderId}}
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

## 9. Mail Flow

Mail supports internal users and external email addresses. Real delivery depends on email configuration.

### 9.1 Send Mail

Use `form-data`.

```http
POST {{base_url}}/mail
Authorization: Bearer {{businessOwnerToken}}
```

Form-data:

| Key | Type | Value |
| --- | --- | --- |
| `to` | Text | `{{employeeEmail}}` |
| `subject` | Text | `Postman mail test` |
| `body` | Text | `Testing mail from Postman.` |
| `isDraft` | Text | `false` |
| `attachments` | File | optional, max 5 |

Expected:

- Status `201`
- Save `data._id` as `mailId`

### 9.2 Save Draft

```http
POST {{base_url}}/mail
Authorization: Bearer {{businessOwnerToken}}
```

Form-data:

| Key | Type | Value |
| --- | --- | --- |
| `to` | Text | `{{employeeEmail}}` |
| `subject` | Text | `Draft mail test` |
| `body` | Text | `Draft body` |
| `isDraft` | Text | `true` |

Expected:

- Status `201`
- Save the draft `_id` if testing update/send draft

### 9.3 Get Mails

```http
GET {{base_url}}/mail?type=inbox&search=Postman&page=1&limit=10
Authorization: Bearer {{businessOwnerToken}}
```

Valid `type` values:

- `inbox`
- `sent`
- `draft`
- `starred`

Expected:

- Status `200`

### 9.4 Get Unread Count

```http
GET {{base_url}}/mail/unread-count
Authorization: Bearer {{employeeToken}}
```

Expected:

- Status `200`

### 9.5 Get Single Mail

```http
GET {{base_url}}/mail/{{mailId}}
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 9.6 Update Mail or Mark As Read

```http
PUT {{base_url}}/mail/{{mailId}}
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "markAsRead": true
}
```

For draft update, use `form-data` with `to`, `subject`, `body`, `isDraft`, and optional `attachments`.

Expected:

- Status `200`

### 9.7 Star or Unstar Mail

```http
PUT {{base_url}}/mail/{{mailId}}/star
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 9.8 Reply To Mail

```http
POST {{base_url}}/mail/{{mailId}}/action
Authorization: Bearer {{employeeToken}}
```

Form-data:

| Key | Type | Value |
| --- | --- | --- |
| `type` | Text | `reply` |
| `body` | Text | `Reply from Postman` |
| `attachments` | File | optional |

Expected:

- Status `201`

### 9.9 Forward Mail

```http
POST {{base_url}}/mail/{{mailId}}/action
Authorization: Bearer {{businessOwnerToken}}
```

Form-data:

| Key | Type | Value |
| --- | --- | --- |
| `type` | Text | `forward` |
| `to` | Text | `someone@example.com` |
| `body` | Text | `Forwarding from Postman` |
| `subject` | Text | optional |
| `attachments` | File | optional |

Expected:

- Status `201`

### 9.10 Delete Mail

```http
DELETE {{base_url}}/mail/{{mailId}}
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

## 10. Call Flow

### 10.1 Start Call

```http
POST {{base_url}}/call
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "receiver": "{{employeeUserId}}",
  "type": "audio",
  "chatId": "{{chatId}}"
}
```

Valid `type` values:

- `audio`
- `video`

Expected:

- Status `201`
- Save `data._id` as `callId`

### 10.2 Accept Call

```http
PUT {{base_url}}/call/{{callId}}/accept
Authorization: Bearer {{employeeToken}}
```

Expected:

- Status `200`

### 10.3 End Call

```http
PUT {{base_url}}/call/{{callId}}/end
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 10.4 Reject Call

Start a new call first.

```http
PUT {{base_url}}/call/{{callId}}/reject
Authorization: Bearer {{employeeToken}}
```

Expected:

- Status `200`

### 10.5 Cancel Call

Start a new call first.

```http
PUT {{base_url}}/call/{{callId}}/cancel
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 10.6 Get My Calls

```http
GET {{base_url}}/call
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 10.7 Get Single Call

```http
GET {{base_url}}/call/{{callId}}
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

## 11. Notifications Flow

Notifications are produced by chat, mail, call, appointment, and other workflows.

### 11.1 List Notifications

```http
GET {{base_url}}/notification?page=1&limit=20
Authorization: Bearer {{businessOwnerToken}}
```

Optional filters:

```http
GET {{base_url}}/notification?type=message&isRead=false&page=1&limit=20
```

Expected:

- Status `200`
- Save one notification `_id` as `notificationId`

### 11.2 Unread Notification Count

```http
GET {{base_url}}/notification/unread-count
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 11.3 Mark One As Read

```http
PUT {{base_url}}/notification/{{notificationId}}/read
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 11.4 Mark All As Read

```http
PUT {{base_url}}/notification/read-all
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 11.5 Delete Notification

```http
DELETE {{base_url}}/notification/{{notificationId}}
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

## 12. AI Data Flow

These endpoints require a valid token and AI helper configuration.

### 12.1 Create AI Data

```http
POST {{base_url}}/ai-data/create-ai-data
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "message": "Summarize my activity for today"
}
```

Alternative body:

```json
{
  "userMessage": "Summarize my activity for today",
  "token": "{{businessOwnerToken}}"
}
```

Expected:

- Status `201`
- Save `data._id` as `aiDataId`

### 12.2 Get AI Data

```http
GET {{base_url}}/ai-data/get-ai-data
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 12.3 Delete AI Data

```http
DELETE {{base_url}}/ai-data/delete-ai-data/{{aiDataId}}
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

## 13. Admin Flow

Prerequisite: seed an admin user, verify it, log in, and save `adminToken`.

Current-code note: admin routes are mounted, but the route file does not call `protect` before controller functions. Some admin controllers read all data without `req.user`; role-specific authorization is not enforced at route level here.

### 13.1 Dashboard Stats

```http
GET {{base_url}}/admin/dashboard
Authorization: Bearer {{adminToken}}
```

Expected:

- Status `200`

### 13.2 Get All Users

```http
GET {{base_url}}/admin/users?page=1&limit=10&role=business_owner&search=qa
Authorization: Bearer {{adminToken}}
```

Expected:

- Status `200`

### 13.3 Get User By ID

```http
GET {{base_url}}/admin/users/{{businessOwnerId}}
Authorization: Bearer {{adminToken}}
```

Expected:

- Status `200`

### 13.4 Update User Role

Use carefully in a disposable database.

```http
PATCH {{base_url}}/admin/users/{{businessOwnerId}}/role
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "role": "business_owner"
}
```

Allowed roles:

- `admin`
- `sale_partner`
- `business_owner`
- `employee`

Expected:

- Status `200`

### 13.5 Suspend User

```http
PATCH {{base_url}}/admin/users/{{businessOwnerId}}/suspend
Authorization: Bearer {{adminToken}}
```

Expected:

- Status `200`
- Running again may toggle or update blocked state depending on controller behavior

### 13.6 Delete User

Run only on disposable users.

```http
DELETE {{base_url}}/admin/users/{{someDisposableUserId}}
Authorization: Bearer {{adminToken}}
```

Expected:

- Status `200`

### 13.7 System Activity

```http
GET {{base_url}}/admin/activity?page=1&limit=10&type=login&userId={{businessOwnerId}}
Authorization: Bearer {{adminToken}}
```

Expected:

- Status `200`

### 13.8 Platform Settings

```http
GET {{base_url}}/admin/settings
Authorization: Bearer {{adminToken}}
```

Expected:

- Status `200`

## 14. Sales Partner Flow

Current-code blocker: `route/salePartner.route.js` uses role guards without `protect`. In the current code these endpoints return `403 Access denied` because `req.user` is not set. Functional testing requires adding `protect` before the role guard in each route.

After middleware is fixed, test:

### 14.1 Partner Dashboard

```http
GET {{base_url}}/partners/dashboard
Authorization: Bearer {{partnerToken}}
```

### 14.2 Create Partner

```http
POST {{base_url}}/partners
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "name": "Partner From Admin",
  "email": "partner2.qa@example.com",
  "password": "Password123",
  "phoneNumber": "+15550000004",
  "businessName": "QA Sales Agency",
  "commissionRate": 20,
  "territory_id": "{{territoryId}}"
}
```

### 14.3 List Partners

```http
GET {{base_url}}/partners?page=1&limit=10&status=active&tier=basic&search=Partner
Authorization: Bearer {{adminToken}}
```

### 14.4 Get Partner By ID

```http
GET {{base_url}}/partners/{{partnerUserId}}
Authorization: Bearer {{adminToken}}
```

### 14.5 Update Partner

```http
PUT {{base_url}}/partners/{{partnerUserId}}
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "commissionRate": 25,
  "tier": "premium",
  "status": "active"
}
```

### 14.6 Partner Performance

```http
GET {{base_url}}/partners/{{partnerUserId}}/performance
Authorization: Bearer {{adminToken}}
```

### 14.7 Assign Territory

```http
PATCH {{base_url}}/partners/{{partnerUserId}}/assign-territory
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "territory_id": "{{territoryId}}"
}
```

### 14.8 Delete Partner

```http
DELETE {{base_url}}/partners/{{partnerUserId}}
Authorization: Bearer {{adminToken}}
```

Expected for all after middleware fix:

- Status `200` or `201`

## 15. Territory Flow

These routes are mounted and currently do not require auth middleware.

### 15.1 Create Territory

```http
POST {{base_url}}/territories
Content-Type: application/json
```

Body:

```json
{
  "name": "Hamburg Center",
  "region": "Hamburg, Germany",
  "description": "Central region"
}
```

Expected:

- Status `201`
- Save `data._id` as `territoryId`

### 15.2 List Territories

```http
GET {{base_url}}/territories?page=1&limit=10&status=unassigned&search=Hamburg
```

### 15.3 Get Territory

```http
GET {{base_url}}/territories/{{territoryId}}
```

### 15.4 Update Territory

```http
PUT {{base_url}}/territories/{{territoryId}}
Content-Type: application/json
```

Body:

```json
{
  "name": "Hamburg Center Updated",
  "region": "Hamburg",
  "status": "active"
}
```

Allowed statuses:

- `active`
- `inactive`
- `unassigned`

### 15.5 Territory Leads

```http
GET {{base_url}}/territories/{{territoryId}}/leads?page=1&limit=10&status=new&sortBy=createdAt&sortOrder=desc
```

### 15.6 Delete Territory

```http
DELETE {{base_url}}/territories/{{territoryId}}
```

Expected:

- Status `200`

## 16. Customer Flow

Current-code blocker: create, import, update, and delete use role guards without `protect`, so they return `403` until middleware is fixed. Read/search routes are reachable.

After middleware is fixed, use admin or sales partner token.

### 16.1 Create Customer

```http
POST {{base_url}}/customers
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "name": "John Customer",
  "email": "john.customer@example.com",
  "phone": "+491234567890",
  "notes": "Prefers classic cuts",
  "tags": ["VIP", "Regular"],
  "owner_id": "{{businessOwnerId}}"
}
```

Expected:

- Status `201`
- Save `data._id` as `customerId`

### 16.2 List Customers

```http
GET {{base_url}}/customers?page=1&limit=10&status=active&search=john
Authorization: Bearer {{businessOwnerToken}}
```

### 16.3 Search Customers

```http
GET {{base_url}}/customers/search?q=john
Authorization: Bearer {{businessOwnerToken}}
```

### 16.4 Get Customer By ID

```http
GET {{base_url}}/customers/{{customerId}}
Authorization: Bearer {{businessOwnerToken}}
```

### 16.5 Update Customer

```http
PUT {{base_url}}/customers/{{customerId}}
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "name": "John Customer Updated",
  "status": "active",
  "tags": ["VIP", "High Value"]
}
```

Allowed statuses:

- `active`
- `inactive`
- `at_risk`

### 16.6 Customer History

```http
GET {{base_url}}/customers/{{customerId}}/history
Authorization: Bearer {{businessOwnerToken}}
```

### 16.7 Import Customers

```http
POST {{base_url}}/customers/import
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "customers": [
    {
      "name": "Imported Customer One",
      "email": "import1@example.com",
      "phone": "+1111111111",
      "owner_id": "{{businessOwnerId}}"
    },
    {
      "name": "Imported Customer Two",
      "email": "import2@example.com",
      "phone": "+2222222222",
      "owner_id": "{{businessOwnerId}}"
    }
  ]
}
```

### 16.8 Delete Customer

```http
DELETE {{base_url}}/customers/{{customerId}}
Authorization: Bearer {{partnerToken}}
```

## 17. Lead Flow

Current-code blocker: create, generate, update, delete, status change, and convert use role guards without `protect`. Functional testing requires adding `protect` before those guards.

### 17.1 Create Lead

```http
POST {{base_url}}/leads
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "name": "Jessica Lead",
  "email": "jessica.lead@example.com",
  "phone": "+491761234567",
  "company": "Wellness Co",
  "source": "website",
  "territory_id": "{{territoryId}}",
  "estimatedValue": 1250,
  "notes": "Interested in premium plan"
}
```

Allowed `source` values:

- `website`
- `referral`
- `ad_campaign`
- `partner`
- `manual`
- `lead_generator`
- `other`

Expected:

- Status `201`
- Save `data._id` as `leadId`

### 17.2 Generate Leads

```http
POST {{base_url}}/leads/generate
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "location": "Hamburg, Germany",
  "businessType": "Barbershop",
  "radius": "10km",
  "generateCount": 5
}
```

### 17.3 List Leads

```http
GET {{base_url}}/leads?page=1&limit=10&status=new&source=website&territory_id={{territoryId}}&search=Jessica
Authorization: Bearer {{businessOwnerToken}}
```

### 17.4 Get Lead

```http
GET {{base_url}}/leads/{{leadId}}
Authorization: Bearer {{businessOwnerToken}}
```

### 17.5 Update Lead

```http
PUT {{base_url}}/leads/{{leadId}}
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "notes": "Updated notes",
  "estimatedValue": 1500
}
```

### 17.6 Change Lead Status

```http
PATCH {{base_url}}/leads/{{leadId}}/status
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "status": "contacted"
}
```

Allowed statuses:

- `new`
- `contacted`
- `qualified`
- `proposal`
- `won`
- `lost`

### 17.7 Convert Lead To Customer

```http
POST {{base_url}}/leads/{{leadId}}/convert
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "owner_id": "{{businessOwnerId}}"
}
```

Expected:

- Status `200`
- Save returned customer ID as `customerId`

### 17.8 Delete Lead

```http
DELETE {{base_url}}/leads/{{leadId}}
Authorization: Bearer {{adminToken}}
```

## 18. Deal Flow

Current-code blocker: deal routes use role guards without `protect`. Functional testing requires route middleware fix.

### 18.1 Create Deal

```http
POST {{base_url}}/deals
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "customer_id": "{{customerId}}",
  "amount": 2500,
  "notes": "Annual subscription deal"
}
```

Expected:

- Status `201`
- Save `data._id` as `dealId`

### 18.2 List Deals

```http
GET {{base_url}}/deals?page=1&limit=10&status=open
Authorization: Bearer {{partnerToken}}
```

### 18.3 Get Deal

```http
GET {{base_url}}/deals/{{dealId}}
Authorization: Bearer {{partnerToken}}
```

### 18.4 Update Deal

```http
PUT {{base_url}}/deals/{{dealId}}
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "amount": 3000,
  "notes": "Updated deal amount"
}
```

### 18.5 Close Deal

```http
PATCH {{base_url}}/deals/{{dealId}}/close
Authorization: Bearer {{partnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "result": "won"
}
```

Allowed deal statuses:

- `open`
- `in_progress`
- `won`
- `lost`

### 18.6 Delete Deal

```http
DELETE {{base_url}}/deals/{{dealId}}
Authorization: Bearer {{adminToken}}
```

## 19. Employees Module Flow

Current-code blocker: `route/employee.route.js` uses role guards without `protect`. Functional testing requires middleware fix. Use `/auth/add-employee` for the currently working employee creation path.

### 19.1 Create Employee Profile

```http
POST {{base_url}}/employees
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "name": "Barber Employee",
  "email": "barber.employee@example.com",
  "password": "Password123",
  "phoneNumber": "+491761111111",
  "position": "Barber",
  "workingHours": {
    "start": "09:00",
    "end": "18:00"
  },
  "daysOff": ["sunday"]
}
```

Expected:

- Status `201`
- Save Employee model ID as `employeeProfileId`
- Save related user ID as `employeeUserId` if returned

### 19.2 List Employees

```http
GET {{base_url}}/employees?page=1&limit=10&status=working
Authorization: Bearer {{businessOwnerToken}}
```

### 19.3 Get Employee By ID

```http
GET {{base_url}}/employees/{{employeeProfileId}}
Authorization: Bearer {{businessOwnerToken}}
```

### 19.4 Update Employee

```http
PUT {{base_url}}/employees/{{employeeProfileId}}
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "position": "Senior Barber"
}
```

### 19.5 Get Employee Schedule

```http
GET {{base_url}}/employees/{{employeeProfileId}}/schedule?startDate=2026-05-01&endDate=2026-05-31
Authorization: Bearer {{businessOwnerToken}}
```

### 19.6 Update Employee Schedule

```http
PATCH {{base_url}}/employees/{{employeeProfileId}}/schedule
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "workingHours": {
    "start": "10:00",
    "end": "19:00"
  },
  "daysOff": ["sunday", "monday"]
}
```

### 19.7 Employee Performance

```http
GET {{base_url}}/employees/{{employeeProfileId}}/performance
Authorization: Bearer {{businessOwnerToken}}
```

### 19.8 Toggle Employee Status

```http
PATCH {{base_url}}/employees/{{employeeProfileId}}/status
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "status": "working"
}
```

Allowed statuses:

- `working`
- `on_break`
- `on_leave`
- `off`

### 19.9 Delete Employee

```http
DELETE {{base_url}}/employees/{{employeeProfileId}}
Authorization: Bearer {{businessOwnerToken}}
```

## 20. Appointment Flow

Both `/appointment` and `/appointments` currently point to the same route file. Use `/appointment` as the canonical path.

Current-code note: the `Appointment` schema supports roles `business_owner` and `employee`, but the appointment controller may have business rules that require a client/employee relationship. Use the generated employee user ID for employee fields.

### 20.1 Get Employees For Booking

```http
GET {{base_url}}/appointment/employees?search=Employee&page=1&limit=50
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`
- Save a returned employee user ID as `employeeUserId`

### 20.2 Get Available Slots

```http
GET {{base_url}}/appointment/available-slots?employee={{employeeUserId}}&date=2026-05-20
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 20.3 Create Appointment

```http
POST {{base_url}}/appointment
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "employee": "{{employeeUserId}}",
  "appointmentDate": "2026-05-20",
  "startTime": "09:00",
  "endTime": "10:00",
  "bookingNotes": "Postman appointment test"
}
```

Expected:

- Status `201`
- Save `data._id` as `appointmentId`

### 20.4 List Appointments

```http
GET {{base_url}}/appointment?status=all&date=2026-05-20&limit=10
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 20.5 My Bookings

```http
GET {{base_url}}/appointment/my-bookings?status=all&page=1&limit=10
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 20.6 Get Appointment

```http
GET {{base_url}}/appointment/{{appointmentId}}
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status `200`

### 20.7 Reschedule Appointment

```http
PUT {{base_url}}/appointment/{{appointmentId}}
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "appointmentDate": "2026-05-21",
  "startTime": "11:00",
  "endTime": "12:00"
}
```

Expected:

- Status `200`

### 20.8 Cancel Appointment

```http
PUT {{base_url}}/appointment/{{appointmentId}}
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "status": "cancelled"
}
```

Expected:

- Status `200`

### 20.9 Employee Calendar

```http
GET {{base_url}}/appointment/employee/calendar?month=5&year=2026
Authorization: Bearer {{employeeToken}}
```

Expected:

- Status `200`

### 20.10 Daily Briefing

```http
GET {{base_url}}/appointment/daily-briefing
Authorization: Bearer {{employeeToken}}
```

Expected:

- Status `200`

### 20.11 Status Flow

Use an appointment assigned to the employee.

```http
PUT {{base_url}}/appointment/{{appointmentId}}
Authorization: Bearer {{employeeToken}}
Content-Type: application/json
```

Body for start:

```json
{
  "status": "started"
}
```

Body for ongoing:

```json
{
  "status": "ongoing"
}
```

Body for complete:

```json
{
  "status": "completed",
  "internalNotes": "Completed from Postman",
  "aiSummary": "QA summary"
}
```

Allowed statuses:

- `upcoming`
- `started`
- `ongoing`
- `completed`
- `cancelled`
- `rescheduled`
- `no_show`

Expected:

- Status `200` for valid transitions

## 21. Appointment Dashboard Route File

Current-code blocker: `route/appointmentdashboard.route.js` is not mounted. The following endpoints are not reachable unless `mainroute/index.js` mounts the router, for example at `/appointment-dashboard`.

If mounted, test:

| Method | Path | Body or Query |
| --- | --- | --- |
| `GET` | `/appointment-dashboard/today` | none |
| `GET` | `/appointment-dashboard/employee/:employeeId` | `startDate`, `endDate` |
| `GET` | `/appointment-dashboard/customer/:customerId` | none |
| `POST` | `/appointment-dashboard` | `customer_id`, `employees_id`, `services`, `date_time`, `duration`, `notes` |
| `GET` | `/appointment-dashboard` | `page`, `limit`, `status`, `employees_id`, `startDate`, `endDate` |
| `GET` | `/appointment-dashboard/:id` | none |
| `PUT` | `/appointment-dashboard/:id` | update fields |
| `PATCH` | `/appointment-dashboard/:id/cancel` | none |
| `PATCH` | `/appointment-dashboard/:id/reschedule` | `date_time`, `employees_id` |
| `PATCH` | `/appointment-dashboard/:id/confirm` | none |

## 22. Free Slots Flow

Current-code blocker: create, update, and delete use `isBusinessOwner` without `protect`. Functional testing requires middleware fix. Read route is public.

### 22.1 Get Free Slots

```http
GET {{base_url}}/free-slots?employees_id={{employeeUserId}}&startDate=2026-05-01&endDate=2026-05-31
```

### 22.2 Create Free Slot

```http
POST {{base_url}}/free-slots
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "employees_id": "{{employeeUserId}}",
  "slot_date": "2026-05-20",
  "start_time": "09:00",
  "end_time": "10:00"
}
```

### 22.3 Update Free Slot

```http
PUT {{base_url}}/free-slots/{{freeSlotId}}
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "isBooked": true
}
```

### 22.4 Delete Free Slot

```http
DELETE {{base_url}}/free-slots/{{freeSlotId}}
Authorization: Bearer {{businessOwnerToken}}
```

## 23. Calendar Flow

Calendar routes are mounted and currently do not require auth middleware, but controllers may use `req.user` if available.

### 23.1 Create Calendar Event

```http
POST {{base_url}}/calendar
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "title": "Team Meeting",
  "start_time": "2026-05-20T10:00:00.000Z",
  "end_time": "2026-05-20T11:00:00.000Z",
  "color": "#4f46e5",
  "allDay": false,
  "notes": "Monthly planning",
  "related_employee_id": "{{employeeUserId}}"
}
```

Expected:

- Status `201`
- Save `data._id` as `calendarEventId`

### 23.2 Get Calendar Events

```http
GET {{base_url}}/calendar?startDate=2026-05-01&endDate=2026-05-31&related_employee_id={{employeeUserId}}
Authorization: Bearer {{businessOwnerToken}}
```

### 23.3 Calendar Insights

```http
GET {{base_url}}/calendar/insights
Authorization: Bearer {{businessOwnerToken}}
```

### 23.4 Sync Google Calendar

```http
POST {{base_url}}/calendar/sync
Authorization: Bearer {{businessOwnerToken}}
```

Expected:

- Status depends on Google integration configuration

### 23.5 Update Calendar Event

```http
PUT {{base_url}}/calendar/{{calendarEventId}}
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "title": "Updated Team Meeting"
}
```

### 23.6 Delete Calendar Event

```http
DELETE {{base_url}}/calendar/{{calendarEventId}}
Authorization: Bearer {{businessOwnerToken}}
```

## 24. Inbox Flow

These routes are mounted without `protect`. Controllers that rely on `req.user` may need middleware added before full functional testing.

### 24.1 Get Conversations

```http
GET {{base_url}}/inbox
Authorization: Bearer {{businessOwnerToken}}
```

### 24.2 Send Inbox Message

```http
POST {{base_url}}/inbox
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "recipientId": "{{employeeUserId}}",
  "content": "Inbox message from Postman"
}
```

### 24.3 Create Group Conversation

```http
POST {{base_url}}/inbox/group
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "participantIds": ["{{employeeUserId}}", "{{businessOwnerId}}"],
  "groupName": "QA Group"
}
```

### 24.4 Get Conversation

```http
GET {{base_url}}/inbox/{{conversationId}}
Authorization: Bearer {{businessOwnerToken}}
```

### 24.5 Mark Conversation Read

```http
PATCH {{base_url}}/inbox/{{conversationId}}/read
Authorization: Bearer {{businessOwnerToken}}
```

### 24.6 Search Messages

```http
GET {{base_url}}/inbox/search?q=Postman
Authorization: Bearer {{businessOwnerToken}}
```

### 24.7 Delete Inbox Message

```http
DELETE {{base_url}}/inbox/{{conversationId}}/messages/{{inboxMessageId}}
Authorization: Bearer {{businessOwnerToken}}
```

## 25. Accounting Flow

Accounting routes are mounted and currently do not require auth middleware, but invoice creation needs ownership fields handled by the controller.

### 25.1 Dashboard

```http
GET {{base_url}}/accounting/dashboard
Authorization: Bearer {{businessOwnerToken}}
```

### 25.2 Revenue Overview

```http
GET {{base_url}}/accounting/revenue?period=month
Authorization: Bearer {{businessOwnerToken}}
```

### 25.3 Create Invoice

```http
POST {{base_url}}/accounting
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "customer_id": "{{customerId}}",
  "amount": 120,
  "type": "invoice",
  "status": "pending",
  "dueDate": "2026-06-12",
  "description": "Haircut and beard trim"
}
```

Allowed `type` values:

- `invoice`
- `payment`
- `refund`
- `expense`

Allowed `status` values:

- `pending`
- `paid`
- `overdue`
- `cancelled`

Expected:

- Status `201`
- Save `data._id` as `invoiceId`

### 25.4 List Invoices

```http
GET {{base_url}}/accounting?page=1&limit=10&status=pending&type=invoice&startDate=2026-05-01&endDate=2026-05-31
Authorization: Bearer {{businessOwnerToken}}
```

### 25.5 Get Invoice

```http
GET {{base_url}}/accounting/{{invoiceId}}
Authorization: Bearer {{businessOwnerToken}}
```

### 25.6 Update Invoice

```http
PUT {{base_url}}/accounting/{{invoiceId}}
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "amount": 150,
  "status": "paid",
  "description": "Updated invoice"
}
```

### 25.7 Record Payment

```http
PATCH {{base_url}}/accounting/{{invoiceId}}/pay
Authorization: Bearer {{businessOwnerToken}}
```

### 25.8 Export Invoices

```http
GET {{base_url}}/accounting/export
Authorization: Bearer {{businessOwnerToken}}
```

### 25.9 Delete Invoice

```http
DELETE {{base_url}}/accounting/{{invoiceId}}
Authorization: Bearer {{businessOwnerToken}}
```

## 26. Earnings Flow

Current-code blocker: earnings routes use role guards without `protect`. Functional testing requires middleware fix.

### 26.1 Partner Earnings Dashboard

```http
GET {{base_url}}/earnings/dashboard
Authorization: Bearer {{partnerToken}}
```

### 26.2 List Earnings

```http
GET {{base_url}}/earnings?page=1&limit=10&status=pending
Authorization: Bearer {{partnerToken}}
```

### 26.3 Get Earning

```http
GET {{base_url}}/earnings/{{earningId}}
Authorization: Bearer {{partnerToken}}
```

### 26.4 Record Earning

```http
POST {{base_url}}/earnings
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "partner_id": "{{partnerUserId}}",
  "deal_id": "{{dealId}}",
  "customer_id": "{{customerId}}",
  "amount": 2500,
  "commission": 500,
  "commissionRate": 20,
  "status": "pending"
}
```

### 26.5 Payouts

```http
GET {{base_url}}/earnings/payouts
Authorization: Bearer {{partnerToken}}
```

### 26.6 Request Withdrawal

```http
POST {{base_url}}/earnings/withdraw
Authorization: Bearer {{partnerToken}}
```

### 26.7 Export Earnings

```http
GET {{base_url}}/earnings/export
Authorization: Bearer {{partnerToken}}
```

## 27. Sales Analytics Flow

These routes are mounted and currently do not require auth middleware.

```http
GET {{base_url}}/analytics/dashboard
GET {{base_url}}/analytics/revenue?period=30d&partner_id={{partnerUserId}}&territory_id={{territoryId}}
GET {{base_url}}/analytics/partners
GET {{base_url}}/analytics/territories
GET {{base_url}}/analytics/funnel
GET {{base_url}}/analytics/top-performers?type=partners&limit=5
GET {{base_url}}/analytics/trends
GET {{base_url}}/analytics/export
```

Expected:

- Status `200`
- Export endpoint may return downloadable/report-style data depending on controller implementation

## 28. Support Ticket Flow

Current-code blocker: admin-only support routes use `isAdmin` without `protect`, so stats, update, close, and assign return `403` until middleware is fixed. Create/list/read/reply are mounted without auth guard.

### 28.1 Create Ticket

```http
POST {{base_url}}/support
Authorization: Bearer {{employeeToken}}
Content-Type: application/json
```

Body:

```json
{
  "subject": "Calendar not syncing",
  "type": "technical_issue",
  "priority": "high",
  "description": "Calendar events are not syncing between web and mobile."
}
```

Allowed `type` values:

- `technical_issue`
- `account_access`
- `billing`
- `data_reports`
- `integration`
- `other`

Allowed `priority` values:

- `low`
- `medium`
- `high`
- `urgent`

Expected:

- Status `201`
- Save `data._id` as `supportTicketId`

### 28.2 List Tickets

```http
GET {{base_url}}/support?page=1&limit=10&status=open&priority=high&type=technical_issue
Authorization: Bearer {{adminToken}}
```

### 28.3 Get Ticket

```http
GET {{base_url}}/support/{{supportTicketId}}
Authorization: Bearer {{adminToken}}
```

### 28.4 Reply To Ticket

```http
POST {{base_url}}/support/{{supportTicketId}}/reply
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "message": "We are checking this issue.",
  "isInternal": false
}
```

### 28.5 Ticket Stats

```http
GET {{base_url}}/support/stats
Authorization: Bearer {{adminToken}}
```

### 28.6 Update Ticket

```http
PUT {{base_url}}/support/{{supportTicketId}}
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "status": "in_progress",
  "priority": "urgent",
  "assigned_to_admin_id": "{{adminUserId}}"
}
```

Allowed statuses:

- `open`
- `in_progress`
- `pending_approval`
- `resolved`
- `closed`

### 28.7 Assign Ticket

```http
PATCH {{base_url}}/support/{{supportTicketId}}/assign
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "admin_id": "{{adminUserId}}"
}
```

### 28.8 Close Ticket

```http
PATCH {{base_url}}/support/{{supportTicketId}}/close
Authorization: Bearer {{adminToken}}
```

## 29. Requests Flow

Current-code blocker: create, approve, and reject use role guards without `protect`. Functional testing requires middleware fix.

### 29.1 Create Request

```http
POST {{base_url}}/requests
Authorization: Bearer {{employeeToken}}
Content-Type: application/json
```

Body:

```json
{
  "type": "time_off",
  "owner_id": "{{businessOwnerId}}",
  "dateRange": {
    "from": "2026-05-26",
    "to": "2026-05-27"
  },
  "durationMinutes": 480,
  "reason": "Family event"
}
```

Allowed types:

- `time_off`
- `break_adjustment`
- `schedule_change`
- `other`

Expected:

- Status `201`
- Save `data._id` as `requestId`

### 29.2 List Requests

```http
GET {{base_url}}/requests?page=1&limit=10&status=pending&type=time_off
Authorization: Bearer {{businessOwnerToken}}
```

### 29.3 Request History

```http
GET {{base_url}}/requests/history
Authorization: Bearer {{employeeToken}}
```

### 29.4 Get Request

```http
GET {{base_url}}/requests/{{requestId}}
Authorization: Bearer {{businessOwnerToken}}
```

### 29.5 Approve Request

```http
PATCH {{base_url}}/requests/{{requestId}}/approve
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "adminNote": "Approved"
}
```

### 29.6 Reject Request

```http
PATCH {{base_url}}/requests/{{requestId}}/reject
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "adminNote": "Rejected due to schedule conflict"
}
```

## 30. Approvals Flow

Approvals are mounted without auth middleware.

### 30.1 Pending Approvals

```http
GET {{base_url}}/approvals?page=1&limit=10&type=account_action&priority=high
Authorization: Bearer {{adminToken}}
```

### 30.2 Approval Stats

```http
GET {{base_url}}/approvals/stats
Authorization: Bearer {{adminToken}}
```

### 30.3 Approval History

```http
GET {{base_url}}/approvals/history?page=1&limit=10
Authorization: Bearer {{adminToken}}
```

### 30.4 Get Approval

```http
GET {{base_url}}/approvals/{{approvalId}}
Authorization: Bearer {{adminToken}}
```

### 30.5 Approve Item

```http
PATCH {{base_url}}/approvals/{{approvalId}}/approve
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "adminNote": "Approved by QA admin"
}
```

### 30.6 Reject Item

```http
PATCH {{base_url}}/approvals/{{approvalId}}/reject
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "adminNote": "Rejected by QA admin"
}
```

### 30.7 Bulk Approve

```http
POST {{base_url}}/approvals/bulk
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "approvalIds": ["{{approvalId}}"]
}
```

## 31. Workflows Flow

Workflows are mounted without auth middleware, but the schema requires `admin_id`. If the controller derives it from `req.user`, add `protect` or include an admin ID if supported by the controller.

### 31.1 Create Custom Workflow

```http
POST {{base_url}}/workflows
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "name": "Send Welcome Email",
  "category": "customer_management",
  "payload": {
    "template": "welcome"
  }
}
```

Allowed categories:

- `partner_management`
- `customer_management`
- `sales_control`
- `territory_control`
- `system_operations`
- `support_actions`

Expected:

- Status `201`
- Save `data._id` as `workflowId`

### 31.2 List Workflows

```http
GET {{base_url}}/workflows?page=1&limit=10&category=customer_management&status=pending
Authorization: Bearer {{adminToken}}
```

### 31.3 Get Workflow

```http
GET {{base_url}}/workflows/{{workflowId}}
Authorization: Bearer {{adminToken}}
```

### 31.4 Execute Workflow

```http
POST {{base_url}}/workflows/execute
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "workflowType": "unlock_account",
  "payload": {
    "userId": "{{businessOwnerId}}",
    "category": "support_actions"
  }
}
```

### 31.5 Workflow Stats

```http
GET {{base_url}}/workflows/stats
Authorization: Bearer {{adminToken}}
```

### 31.6 Workflow History

```http
GET {{base_url}}/workflows/history?page=1&limit=10
Authorization: Bearer {{adminToken}}
```

### 31.7 Update Workflow

```http
PUT {{base_url}}/workflows/{{workflowId}}
Authorization: Bearer {{adminToken}}
Content-Type: application/json
```

Body:

```json
{
  "name": "Updated Workflow Name",
  "category": "support_actions",
  "payload": {
    "template": "updated"
  }
}
```

## 32. Activity Flow

Activity routes are mounted without auth middleware.

```http
GET {{base_url}}/activity?page=1&limit=10&type=user_action&startDate=2026-05-01&endDate=2026-05-31
GET {{base_url}}/activity/stats
GET {{base_url}}/activity/filter?type=user_action&page=1&limit=10
GET {{base_url}}/activity/export
GET {{base_url}}/activity/{{entityType}}/{{entityId}}
```

Example entity request:

```http
GET {{base_url}}/activity/user/{{businessOwnerId}}
```

Expected:

- Status `200`

## 33. Kora Go Flow

Kora Go routes are mounted without auth middleware.

### 33.1 Overview

```http
GET {{base_url}}/kora-go/overview
Authorization: Bearer {{businessOwnerToken}}
```

### 33.2 Live Activity

```http
GET {{base_url}}/kora-go/live-activity
Authorization: Bearer {{businessOwnerToken}}
```

### 33.3 App Requests

```http
GET {{base_url}}/kora-go/app-requests?page=1&limit=20&type=time_off
Authorization: Bearer {{businessOwnerToken}}
```

### 33.4 Settings

```http
GET {{base_url}}/kora-go/settings
Authorization: Bearer {{businessOwnerToken}}
```

### 33.5 Invite Employee

```http
POST {{base_url}}/kora-go/invite
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "employee_id": "{{employeeProfileId}}"
}
```

### 33.6 Update Employee Access

```http
PATCH {{base_url}}/kora-go/{{employeeProfileId}}/access
Authorization: Bearer {{businessOwnerToken}}
Content-Type: application/json
```

Body:

```json
{
  "status": "disabled"
}
```

## 34. Kora Assistant Flow

Kora Assistant routes are mounted without auth middleware. AI behavior depends on external AI configuration.

### 34.1 Send Message

```http
POST {{base_url}}/kora-assistant/message
Content-Type: application/json
```

Body:

```json
{
  "message": "Show me today's appointments"
}
```

Expected:

- Status `200`

### 34.2 Conversation History

```http
GET {{base_url}}/kora-assistant/history
```

### 34.3 Smart Suggestions

```http
GET {{base_url}}/kora-assistant/suggestions
```

### 34.4 Capabilities

```http
GET {{base_url}}/kora-assistant/capabilities
```

### 34.5 Clear History

```http
DELETE {{base_url}}/kora-assistant/history
```

## 35. Full Mounted Endpoint Checklist

Use this checklist to confirm every mounted route has been tested.

| Group | Method | Path |
| --- | --- | --- |
| Auth | `POST` | `/auth/register` |
| Auth | `POST` | `/auth/verify-email` |
| Auth | `POST` | `/auth/login` |
| Auth | `POST` | `/auth/forget-password` |
| Auth | `POST` | `/auth/reset-password` |
| Auth | `POST` | `/auth/verify-reset-otp` |
| Auth | `POST` | `/auth/logout` |
| Auth | `POST` | `/auth/add-employee` |
| Auth | `POST` | `/auth/add-sales-partner` |
| User | `GET` | `/user/profile` |
| User | `PUT` | `/user/profile` |
| User | `PUT` | `/user/change-password` |
| Work | `POST` | `/work/attendance` |
| Work | `GET` | `/work/attendance` |
| Work | `GET` | `/work/attendance/all` |
| Work | `POST` | `/work/leave` |
| Work | `GET` | `/work/leave` |
| Work | `GET` | `/work/leave/:id` |
| Work | `PUT` | `/work/leave/:id/action` |
| Work | `GET` | `/work/leave-balance` |
| Chat | `GET` | `/chat` |
| Chat | `POST` | `/chat/open-conversation` |
| Message | `POST` | `/message/send` |
| Message | `PUT` | `/message/:chatId/read` |
| Message | `PUT` | `/message/:id/edit` |
| Message | `PUT` | `/message/:id/delete-for-me` |
| Message | `PUT` | `/message/:id/delete-for-everyone` |
| Mail | `POST` | `/mail` |
| Mail | `GET` | `/mail` |
| Mail | `GET` | `/mail/unread-count` |
| Mail | `GET` | `/mail/:id` |
| Mail | `PUT` | `/mail/:id` |
| Mail | `PUT` | `/mail/:id/star` |
| Mail | `DELETE` | `/mail/:id` |
| Mail | `POST` | `/mail/:id/action` |
| Call | `POST` | `/call` |
| Call | `PUT` | `/call/:id/accept` |
| Call | `PUT` | `/call/:id/reject` |
| Call | `PUT` | `/call/:id/cancel` |
| Call | `PUT` | `/call/:id/end` |
| Call | `GET` | `/call` |
| Call | `GET` | `/call/:id` |
| Folder | `POST` | `/folder` |
| Folder | `GET` | `/folder` |
| Folder | `PUT` | `/folder/:folderId` |
| Folder | `DELETE` | `/folder/:folderId` |
| Folder | `POST` | `/folder/:folderId/chats` |
| Folder | `DELETE` | `/folder/:folderId/chats/:chatId` |
| Folder | `GET` | `/folder/:folderId/chats` |
| Notification | `GET` | `/notification` |
| Notification | `GET` | `/notification/unread-count` |
| Notification | `PUT` | `/notification/read-all` |
| Notification | `PUT` | `/notification/:id/read` |
| Notification | `DELETE` | `/notification/:id` |
| AI Data | `POST` | `/ai-data/create-ai-data` |
| AI Data | `GET` | `/ai-data/get-ai-data` |
| AI Data | `DELETE` | `/ai-data/delete-ai-data/:id` |
| Admin | `GET` | `/admin/dashboard` |
| Admin | `GET` | `/admin/users` |
| Admin | `GET` | `/admin/users/:id` |
| Admin | `PATCH` | `/admin/users/:id/role` |
| Admin | `PATCH` | `/admin/users/:id/suspend` |
| Admin | `DELETE` | `/admin/users/:id` |
| Admin | `GET` | `/admin/activity` |
| Admin | `GET` | `/admin/settings` |
| Partners | `GET` | `/partners/dashboard` |
| Partners | `POST` | `/partners` |
| Partners | `GET` | `/partners` |
| Partners | `GET` | `/partners/:id` |
| Partners | `PUT` | `/partners/:id` |
| Partners | `DELETE` | `/partners/:id` |
| Partners | `GET` | `/partners/:id/performance` |
| Partners | `PATCH` | `/partners/:id/assign-territory` |
| Territories | `POST` | `/territories` |
| Territories | `GET` | `/territories` |
| Territories | `GET` | `/territories/:id` |
| Territories | `PUT` | `/territories/:id` |
| Territories | `DELETE` | `/territories/:id` |
| Territories | `GET` | `/territories/:id/leads` |
| Customers | `GET` | `/customers/search` |
| Customers | `POST` | `/customers/import` |
| Customers | `POST` | `/customers` |
| Customers | `GET` | `/customers` |
| Customers | `GET` | `/customers/:id` |
| Customers | `PUT` | `/customers/:id` |
| Customers | `DELETE` | `/customers/:id` |
| Customers | `GET` | `/customers/:id/history` |
| Leads | `POST` | `/leads/generate` |
| Leads | `POST` | `/leads` |
| Leads | `GET` | `/leads` |
| Leads | `GET` | `/leads/:id` |
| Leads | `PUT` | `/leads/:id` |
| Leads | `DELETE` | `/leads/:id` |
| Leads | `PATCH` | `/leads/:id/status` |
| Leads | `POST` | `/leads/:id/convert` |
| Deals | `POST` | `/deals` |
| Deals | `GET` | `/deals` |
| Deals | `GET` | `/deals/:id` |
| Deals | `PUT` | `/deals/:id` |
| Deals | `DELETE` | `/deals/:id` |
| Deals | `PATCH` | `/deals/:id/close` |
| Employees | `POST` | `/employees` |
| Employees | `GET` | `/employees` |
| Employees | `GET` | `/employees/:id` |
| Employees | `PUT` | `/employees/:id` |
| Employees | `DELETE` | `/employees/:id` |
| Employees | `GET` | `/employees/:id/schedule` |
| Employees | `PATCH` | `/employees/:id/schedule` |
| Employees | `GET` | `/employees/:id/performance` |
| Employees | `PATCH` | `/employees/:id/status` |
| Appointment | `POST` | `/appointment` |
| Appointment | `GET` | `/appointment/available-slots` |
| Appointment | `GET` | `/appointment` |
| Appointment | `GET` | `/appointment/employees` |
| Appointment | `GET` | `/appointment/my-bookings` |
| Appointment | `GET` | `/appointment/employee/calendar` |
| Appointment | `GET` | `/appointment/daily-briefing` |
| Appointment | `GET` | `/appointment/:id` |
| Appointment | `PUT` | `/appointment/:id` |
| Free Slots | `GET` | `/free-slots` |
| Free Slots | `POST` | `/free-slots` |
| Free Slots | `PUT` | `/free-slots/:id` |
| Free Slots | `DELETE` | `/free-slots/:id` |
| Calendar | `GET` | `/calendar/insights` |
| Calendar | `POST` | `/calendar/sync` |
| Calendar | `GET` | `/calendar` |
| Calendar | `POST` | `/calendar` |
| Calendar | `PUT` | `/calendar/:id` |
| Calendar | `DELETE` | `/calendar/:id` |
| Inbox | `GET` | `/inbox/search` |
| Inbox | `GET` | `/inbox` |
| Inbox | `POST` | `/inbox` |
| Inbox | `POST` | `/inbox/group` |
| Inbox | `GET` | `/inbox/:id` |
| Inbox | `PATCH` | `/inbox/:id/read` |
| Inbox | `DELETE` | `/inbox/:conversationId/messages/:messageId` |
| Accounting | `GET` | `/accounting/dashboard` |
| Accounting | `GET` | `/accounting/revenue` |
| Accounting | `GET` | `/accounting/export` |
| Accounting | `GET` | `/accounting` |
| Accounting | `POST` | `/accounting` |
| Accounting | `GET` | `/accounting/:id` |
| Accounting | `PUT` | `/accounting/:id` |
| Accounting | `DELETE` | `/accounting/:id` |
| Accounting | `PATCH` | `/accounting/:id/pay` |
| Earnings | `GET` | `/earnings/dashboard` |
| Earnings | `GET` | `/earnings/payouts` |
| Earnings | `GET` | `/earnings/export` |
| Earnings | `POST` | `/earnings/withdraw` |
| Earnings | `GET` | `/earnings` |
| Earnings | `POST` | `/earnings` |
| Earnings | `GET` | `/earnings/:id` |
| Analytics | `GET` | `/analytics/dashboard` |
| Analytics | `GET` | `/analytics/revenue` |
| Analytics | `GET` | `/analytics/partners` |
| Analytics | `GET` | `/analytics/territories` |
| Analytics | `GET` | `/analytics/funnel` |
| Analytics | `GET` | `/analytics/top-performers` |
| Analytics | `GET` | `/analytics/trends` |
| Analytics | `GET` | `/analytics/export` |
| Support | `GET` | `/support/stats` |
| Support | `POST` | `/support` |
| Support | `GET` | `/support` |
| Support | `GET` | `/support/:id` |
| Support | `PUT` | `/support/:id` |
| Support | `PATCH` | `/support/:id/close` |
| Support | `POST` | `/support/:id/reply` |
| Support | `PATCH` | `/support/:id/assign` |
| Requests | `POST` | `/requests` |
| Requests | `GET` | `/requests` |
| Requests | `GET` | `/requests/history` |
| Requests | `GET` | `/requests/:id` |
| Requests | `PATCH` | `/requests/:id/approve` |
| Requests | `PATCH` | `/requests/:id/reject` |
| Approvals | `GET` | `/approvals/stats` |
| Approvals | `GET` | `/approvals/history` |
| Approvals | `POST` | `/approvals/bulk` |
| Approvals | `GET` | `/approvals` |
| Approvals | `GET` | `/approvals/:id` |
| Approvals | `PATCH` | `/approvals/:id/approve` |
| Approvals | `PATCH` | `/approvals/:id/reject` |
| Workflows | `GET` | `/workflows/stats` |
| Workflows | `GET` | `/workflows/history` |
| Workflows | `POST` | `/workflows/execute` |
| Workflows | `GET` | `/workflows` |
| Workflows | `POST` | `/workflows` |
| Workflows | `GET` | `/workflows/:id` |
| Workflows | `PUT` | `/workflows/:id` |
| Activity | `GET` | `/activity/stats` |
| Activity | `GET` | `/activity/filter` |
| Activity | `GET` | `/activity/export` |
| Activity | `GET` | `/activity` |
| Activity | `GET` | `/activity/:entityType/:entityId` |
| Kora Go | `GET` | `/kora-go/overview` |
| Kora Go | `GET` | `/kora-go/live-activity` |
| Kora Go | `GET` | `/kora-go/app-requests` |
| Kora Go | `GET` | `/kora-go/settings` |
| Kora Go | `POST` | `/kora-go/invite` |
| Kora Go | `PATCH` | `/kora-go/:id/access` |
| Kora Assistant | `POST` | `/kora-assistant/message` |
| Kora Assistant | `GET` | `/kora-assistant/history` |
| Kora Assistant | `GET` | `/kora-assistant/suggestions` |
| Kora Assistant | `DELETE` | `/kora-assistant/history` |
| Kora Assistant | `GET` | `/kora-assistant/capabilities` |

## 36. Negative Test Checklist

Run these after the happy path.

| Scenario | Request | Expected |
| --- | --- | --- |
| Missing token | Any protected route without `Authorization` | `401`, `Token not found` |
| Invalid token | Protected route with `Bearer invalid` | `401`, `Invalid or expired token` |
| Duplicate registration | Register the same email twice | `400`, `Email already exists` |
| Login before verification | Register but do not verify, then login | `403`, `Email not verified` |
| Wrong password | Login with wrong password | `403`, `Wrong password` |
| Non-owner adds employee | `/auth/add-employee` with employee token | `403` |
| Invalid service | Update profile with unknown `service` | `400` |
| Business owner uses employee work route | `/work/attendance` with owner token | `403` |
| Empty message | `/message/send` without text and files | `400` |
| Duplicate folder | Create same folder name twice | `400` |
| Invalid mail type | `/mail?type=trash` | `400` |
| Call self | `/call` where receiver is current user | `400` |
| Invalid ObjectId | Any `/:id` route with bad ID | `400` or `404` depending on controller |
| Role guard without protect | Affected CRM/admin modules | Current code returns `403`; add `protect` for functional role testing |

## 37. Suggested Postman Test Scripts

### Save Login Tokens

```javascript
const res = pm.response.json();

pm.test("login succeeded", function () {
  pm.expect(pm.response.code).to.eql(200);
  pm.expect(res.data.accessToken).to.be.a("string");
});

if (res.data.role === "business_owner") {
  pm.collectionVariables.set("businessOwnerToken", res.data.accessToken);
  pm.collectionVariables.set("businessOwnerId", res.data._id);
}

if (res.data.role === "employee") {
  pm.collectionVariables.set("employeeToken", res.data.accessToken);
  pm.collectionVariables.set("employeeUserId", res.data._id);
}

if (res.data.role === "admin") {
  pm.collectionVariables.set("adminToken", res.data.accessToken);
  pm.collectionVariables.set("adminUserId", res.data._id);
}

if (res.data.role === "sale_partner") {
  pm.collectionVariables.set("partnerToken", res.data.accessToken);
  pm.collectionVariables.set("partnerUserId", res.data._id);
}
```

### Save Created IDs

Adjust the variable name per request.

```javascript
const res = pm.response.json();

pm.test("request succeeded", function () {
  pm.expect(pm.response.code).to.be.oneOf([200, 201]);
});

if (res.data?._id) {
  pm.collectionVariables.set("lastCreatedId", res.data._id);
}
```

### Common Success Assertion

```javascript
const res = pm.response.json();

pm.test("success is true", function () {
  pm.expect(res.success).to.eql(true);
});
```

## 38. Completion Criteria

The backend test pass is complete when:

- Server health check passes.
- Business owner register, verify, login, password reset, profile update, and password change pass.
- Employee creation, verification, login, attendance, leave, and leave balance pass.
- Chat, message, folder, mail, call, and notification flows pass with two users.
- AI data create, list, and delete pass when AI configuration is available.
- Admin and sales partner flows pass after required admin/partner seed setup and middleware wiring.
- Territory, customer, lead, deal, employee, appointment, free-slot, and calendar flows pass.
- Accounting, earnings, analytics, support, requests, approvals, workflows, activity, Kora Go, and Kora Assistant endpoints have each been tested.
- Negative tests return the expected validation, authorization, not-found, or current-code blocker responses.
