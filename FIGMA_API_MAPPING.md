# KoraAI — Figma Screen to API Mapping

## ROLE: BUSINESS OWNER (Customer / Barbershop Owner)

### Screen 1: Dashboard (Main)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Today's Appointments count card | Get Today Appointments | GET | `/api/v1/appointments/today` |
| This Week appointments count | Get All Appointments (weekly) | GET | `/api/v1/appointments?startDate=&endDate=` |
| Active Employees count | Get All Employees | GET | `/api/v1/employees` |
| Revenue This Month | Get Accounting Dashboard | GET | `/api/v1/accounting/dashboard` |
| Today's Schedule list | Get Today Appointments | GET | `/api/v1/appointments/today` |
| Kora Assistant chat widget | Send Message to Kora | POST | `/api/v1/kora-assistant/message` |
| Kora Suggestions cards | Get Smart Suggestions | GET | `/api/v1/kora-assistant/suggestions` |
| Quick Action: New Appointment | Create Appointment | POST | `/api/v1/appointments` |
| Quick Action: Create Invoice | Create Invoice | POST | `/api/v1/accounting` |
| Quick Action: Send Message | Send Message | POST | `/api/v1/inbox` |
| Quick Action: Manage Employees | Get All Employees | GET | `/api/v1/employees` |
| Quick Action: Settings | Get Profile | GET | `/api/v1/users/profile` |

### Screen 2: New Appointment Modal (Step 1 - Details)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Customer search dropdown | Search Customers | GET | `/api/v1/customers/search?q=` |
| Date & Time picker | Get Free Slots | GET | `/api/v1/free-slots?employees_id=&startDate=&endDate=` |
| Employee dropdown | Get All Employees | GET | `/api/v1/employees` |

### Screen 3: New Appointment Modal (Step 2 - Services)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Services list with checkboxes | (Static list from owner config) | - | - |
| Selected Services total | (Calculated client-side) | - | - |

### Screen 4: New Appointment Modal (Step 3 - Confirm)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Confirm Appointment button | Create Appointment | POST | `/api/v1/appointments` |

### Screen 5: Kora Assistant (AI Chat Page)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Send message | Send Message to Kora | POST | `/api/v1/kora-assistant/message` |
| Recent Conversations list | Get Conversation History | GET | `/api/v1/kora-assistant/history` |
| Smart Suggestions panel | Get Smart Suggestions | GET | `/api/v1/kora-assistant/suggestions` |
| Explore Capabilities link | Get Assistant Capabilities | GET | `/api/v1/kora-assistant/capabilities` |

### Screen 6: Live View
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Active Conversations count | Get Conversations | GET | `/api/v1/inbox` |
| Appointments Today count | Get Today Appointments | GET | `/api/v1/appointments/today` |
| Live Activity Feed | Get Activity Feed | GET | `/api/v1/activity` |
| Active Conversations panel | Get Conversations | GET | `/api/v1/inbox` |
| Today's Appointments panel | Get Today Appointments | GET | `/api/v1/appointments/today` |
| Resource Status (Barbers/Chairs) | Get All Employees | GET | `/api/v1/employees` |

### Screen 7: Tasks (Employee Schedule View)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Appointments stat | Get All Appointments | GET | `/api/v1/appointments` |
| Free Slots count | Get Free Slots | GET | `/api/v1/free-slots` |
| Busy Days / Overbooked stat | Get All Appointments | GET | `/api/v1/appointments` |
| No Shows count | Get Employee Performance | GET | `/api/v1/employees/:id/performance` |
| Kora Insights cards | Get Calendar Insights | GET | `/api/v1/calendar/insights` |
| Weekly employee grid | Get Employee Schedule | GET | `/api/v1/employees/:id/schedule` |
| Day detail modal | Get Appointments By Employee | GET | `/api/v1/appointments/employee/:employeeId` |
| Add Appointment (quick action) | Create Appointment | POST | `/api/v1/appointments` |
| Assign Task | Update Employee | PUT | `/api/v1/employees/:id` |

### Screen 8: Calendar (Full Calendar)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Calendar week view | Get Calendar Events | GET | `/api/v1/calendar?startDate=&endDate=` |
| Team Calendar tabs | Get Appointments By Employee | GET | `/api/v1/appointments/employee/:employeeId` |
| Kora Insights bar | Get Calendar Insights | GET | `/api/v1/calendar/insights` |
| + Create Appointment button | Create Appointment | POST | `/api/v1/appointments` |
| Appointment detail popup | Get Appointment By ID | GET | `/api/v1/appointments/:id` |
| Create Appointment modal | Create Appointment | POST | `/api/v1/appointments` |
| Edit Appointment | Update Appointment | PUT | `/api/v1/appointments/:id` |
| Reschedule | Reschedule Appointment | PATCH | `/api/v1/appointments/:id/reschedule` |
| Cancel Appointment | Cancel Appointment | PATCH | `/api/v1/appointments/:id/cancel` |
| Google Calendar sync | Sync Google Calendar | POST | `/api/v1/calendar/sync` |
| Friday overbooked indicator | Get All Appointments | GET | `/api/v1/appointments?startDate=&endDate=` |

### Screen 9: Inbox (Messages)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Conversations list | Get Conversations | GET | `/api/v1/inbox` |
| Open conversation | Get Conversation By ID | GET | `/api/v1/inbox/:id` |
| Send message | Send Message | POST | `/api/v1/inbox` |
| Mark as read | Mark As Read | PATCH | `/api/v1/inbox/:id/read` |
| Group chat | Create Group Conversation | POST | `/api/v1/inbox/group` |
| Delete message | Delete Message | DELETE | `/api/v1/inbox/:conversationId/messages/:messageId` |
| Search conversations | Search Messages | GET | `/api/v1/inbox/search?q=` |
| Notification badge (3) | Get Notifications | GET | `/api/v1/notifications` |

### Screen 10: Employees
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Employees stat | Get All Employees | GET | `/api/v1/employees` |
| Active Today stat | Get All Employees (status=working) | GET | `/api/v1/employees?status=working` |
| Kora Insights | Get Smart Suggestions | GET | `/api/v1/kora-assistant/suggestions` |
| Employee cards grid | Get All Employees | GET | `/api/v1/employees` |
| + Add Employee button | Create Employee | POST | `/api/v1/employees` |
| Employee detail panel (right) | Get Employee By ID | GET | `/api/v1/employees/:id` |
| Employee performance tab | Get Employee Performance | GET | `/api/v1/employees/:id/performance` |
| Employee schedule tab | Get Employee Schedule | GET | `/api/v1/employees/:id/schedule` |
| Today's Schedule panel | Get Appointments By Employee | GET | `/api/v1/appointments/employee/:employeeId` |
| Working/On Break status toggle | Toggle Employee Status | PATCH | `/api/v1/employees/:id/status` |
| Edit Profile | Update Employee | PUT | `/api/v1/employees/:id` |
| Set Schedule | Update Employee Schedule | PATCH | `/api/v1/employees/:id/schedule` |

### Screen 11: Requests (Employee Requests)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Pending Requests count | Get All Requests (pending) | GET | `/api/v1/requests?status=pending` |
| Approved Today count | Get All Requests (approved) | GET | `/api/v1/requests?status=approved` |
| All Requests list | Get All Requests | GET | `/api/v1/requests` |
| Approve button | Approve Request | PATCH | `/api/v1/requests/:id/approve` |
| Reject button | Reject Request | PATCH | `/api/v1/requests/:id/reject` |
| Request Details panel | Get Request By ID | GET | `/api/v1/requests/:id` |
| Request History | Get Request History | GET | `/api/v1/requests/history` |

### Screen 12: Accounting
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Revenue Today card | Get Accounting Dashboard | GET | `/api/v1/accounting/dashboard` |
| Revenue This Week card | Get Accounting Dashboard | GET | `/api/v1/accounting/dashboard` |
| Revenue This Month card | Get Accounting Dashboard | GET | `/api/v1/accounting/dashboard` |
| Outstanding Payments | Get Accounting Dashboard | GET | `/api/v1/accounting/dashboard` |
| Revenue Overview chart | Get Revenue Overview | GET | `/api/v1/accounting/revenue?period=month` |
| Invoices table | Get All Invoices | GET | `/api/v1/accounting` |
| + Create Invoice button | Create Invoice | POST | `/api/v1/accounting` |
| Invoice detail | Get Invoice By ID | GET | `/api/v1/accounting/:id` |
| Mark Paid (eye icon) | Record Payment | PATCH | `/api/v1/accounting/:id/pay` |
| Payments Overview donut | Get Accounting Dashboard | GET | `/api/v1/accounting/dashboard` |
| View all invoices | Get All Invoices (paginated) | GET | `/api/v1/accounting?page=2` |
| Export invoices | Export Invoices | GET | `/api/v1/accounting/export` |

### Screen 13: Kora Go (Mobile App Management)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Employees with App Access count | Get Overview | GET | `/api/v1/kora-go/overview` |
| Active Now count | Get Overview | GET | `/api/v1/kora-go/overview` |
| Pending Invites count | Get Overview | GET | `/api/v1/kora-go/overview` |
| App Activity Today | Get Overview | GET | `/api/v1/kora-go/overview` |
| Access Management table | Get App Settings | GET | `/api/v1/kora-go/settings` |
| + Invite Employee button | Invite Employee | POST | `/api/v1/kora-go/invite` |
| Enable/Disable toggle | Update Employee Access | PATCH | `/api/v1/kora-go/:id/access` |
| Live App Activity | Get Live App Activity | GET | `/api/v1/kora-go/live-activity` |
| Requests from App | Get App Requests | GET | `/api/v1/kora-go/app-requests` |
| Approve/Reject app request | Approve/Reject Request | PATCH | `/api/v1/requests/:id/approve` |

### Screen 14: Profile Page
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Profile Information form | Get Profile | GET | `/api/v1/users/profile` |
| Save Changes (profile) | Update Profile | PUT | `/api/v1/users/profile` |
| Profile photo upload | Upload Avatar | POST | `/api/v1/users/upload-avatar` |
| Business Information form | Get Profile | GET | `/api/v1/users/profile` |
| Plan Usage stats | Get Profile | GET | `/api/v1/users/profile` |

### Screen 15: Settings
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Account Information | Get Profile | GET | `/api/v1/users/profile` |
| Save Changes | Update Profile | PUT | `/api/v1/users/profile` |
| Change Password | Change Password | PATCH | `/api/v1/users/change-password` |
| Interface Preferences | Get Platform Settings | GET | `/api/v1/admin/settings` |
| Logout | Logout | POST | `/api/v1/auth/logout` |


### Screen 16 & 17: Website Builder
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Website Overview stats | Get Website Overview | GET | `/api/v1/website` |
| Pages list | Get Pages | GET | `/api/v1/website/pages` |
| Add New Page | Create Page | POST | `/api/v1/website/pages` |
| Edit Page | Update Page | PUT | `/api/v1/website/pages/:pageId` |
| Delete Page | Delete Page | DELETE | `/api/v1/website/pages/:pageId` |
| Theme & Design panel | Get Theme | GET | `/api/v1/website/theme` |
| Save theme changes | Update Theme | PUT | `/api/v1/website/theme` |
| Booking System setup | Get Booking System | GET | `/api/v1/website/booking` |
| Save booking settings | Update Booking System | PUT | `/api/v1/website/booking` |
| Publish Website button | Publish Website | POST | `/api/v1/website/publish` |

---

## ROLE: SALE PARTNER

### Screen 18: Partner Dashboard
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Customers card | Get Partner Dashboard | GET | `/api/v1/partners/dashboard` |
| Total Leads card | Get Partner Dashboard | GET | `/api/v1/partners/dashboard` |
| Leads Generated card | Get Partner Dashboard | GET | `/api/v1/partners/dashboard` |
| Deals Closed card | Get Partner Dashboard | GET | `/api/v1/partners/dashboard` |
| Commission This Month card | Get Partner Dashboard | GET | `/api/v1/partners/dashboard` |
| Active Leads list | Get All Leads | GET | `/api/v1/leads?status=new` |
| Kora Assistant widget | Send Message to Kora | POST | `/api/v1/kora-assistant/message` |
| Kora Suggestions | Get Smart Suggestions | GET | `/api/v1/kora-assistant/suggestions` |
| Quick Action: Create Lead | Create Lead | POST | `/api/v1/leads` |
| Quick Action: Generate Leads | Generate Leads (AI) | POST | `/api/v1/leads/generate` |
| Quick Action: Add Customer | Create Customer | POST | `/api/v1/customers` |
| Quick Action: Add Appointment | Create Appointment | POST | `/api/v1/appointments` |
| Quick Action: View Earnings | Get Earnings Dashboard | GET | `/api/v1/earnings/dashboard` |

### Screen 19: Partner Calendar
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Calendar week view | Get Calendar Events | GET | `/api/v1/calendar?startDate=&endDate=` |
| + Create Appointment | Create Appointment | POST | `/api/v1/appointments` |

### Screen 20: Partner Inbox
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Conversations list | Get Conversations | GET | `/api/v1/inbox` |
| Send message | Send Message | POST | `/api/v1/inbox` |
| Mark as read | Mark As Read | PATCH | `/api/v1/inbox/:id/read` |

### Screen 21: Partner Customers
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Customers stat | Get All Customers | GET | `/api/v1/customers` |
| Customers table | Get All Customers | GET | `/api/v1/customers` |
| Customer Details panel | Get Customer By ID | GET | `/api/v1/customers/:id` |
| Customer History | Get Customer History | GET | `/api/v1/customers/:id/history` |
| Add Customer button | Create Customer | POST | `/api/v1/customers` |
| Import Customers | Import Customers | POST | `/api/v1/customers/import` |
| Book Appointment | Create Appointment | POST | `/api/v1/appointments` |
| Send Message | Send Message | POST | `/api/v1/inbox` |
| Export List | (CSV download) | GET | `/api/v1/customers` |

### Screen 22: Leads
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| All Leads count tabs | Get All Leads | GET | `/api/v1/leads` |
| Leads table | Get All Leads | GET | `/api/v1/leads` |
| Lead Overview donut chart | Get All Leads (with overview) | GET | `/api/v1/leads` |
| Lead Sources bar | Get All Leads | GET | `/api/v1/leads` |
| + Add Lead button | Create Lead | POST | `/api/v1/leads` |
| Change lead status dropdown | Change Lead Status | PATCH | `/api/v1/leads/:id/status` |
| Convert to customer | Convert Lead To Customer | POST | `/api/v1/leads/:id/convert` |
| Recent Activity | Get Activity By Entity | GET | `/api/v1/activity/lead/:id` |

### Screen 23: Lead Generator (AI)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Location input | Generate Leads (AI) | POST | `/api/v1/leads/generate` |
| Business Type dropdown | Generate Leads (AI) | POST | `/api/v1/leads/generate` |
| Radius dropdown | Generate Leads (AI) | POST | `/api/v1/leads/generate` |
| Generate Leads button | Generate Leads (AI) | POST | `/api/v1/leads/generate` |
| Generated Leads list | Get All Leads (source=lead_generator) | GET | `/api/v1/leads?source=lead_generator` |
| + Add to Leads button | Change Lead Status | PATCH | `/api/v1/leads/:id/status` |
| Lead detail popup | Get Lead By ID | GET | `/api/v1/leads/:id` |

### Screen 24: Earnings
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Earnings card | Get Earnings Dashboard | GET | `/api/v1/earnings/dashboard` |
| This Month card | Get Earnings Dashboard | GET | `/api/v1/earnings/dashboard` |
| Pending Payout card | Get Earnings Dashboard | GET | `/api/v1/earnings/dashboard` |
| Avg Commission card | Get Earnings Dashboard | GET | `/api/v1/earnings/dashboard` |
| Earnings Overview chart | Get Earnings Dashboard | GET | `/api/v1/earnings/dashboard` |
| Deals table | Get All Earnings | GET | `/api/v1/earnings` |
| Payouts tab | Get Payouts | GET | `/api/v1/earnings/payouts` |
| Withdraw Earnings button | Request Withdrawal | POST | `/api/v1/earnings/withdraw` |
| Export Report | Export Earnings Report | GET | `/api/v1/earnings/export` |

### Screen 25: Actions (Partner Workflows)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Add New Customer workflow | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Generate Access Code | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Edit Organization Data | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Login/Access Help | Create Ticket | POST | `/api/v1/support` |
| Calendar/Booking Fix | Create Ticket | POST | `/api/v1/support` |
| Create Appointment | Create Appointment | POST | `/api/v1/appointments` |
| Send Message | Send Message | POST | `/api/v1/inbox` |
| Change Lead Status | Change Lead Status | PATCH | `/api/v1/leads/:id/status` |
| Follow Up task | Create Custom Workflow | POST | `/api/v1/workflows` |
| Active Actions list | Get Workflow History | GET | `/api/v1/workflows/history` |

### Screen 26: Support (Partner)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Help Center categories | Get Ticket Stats | GET | `/api/v1/support/stats` |
| My Requests list | Get All Tickets | GET | `/api/v1/support` |
| New Request button | Create Ticket | POST | `/api/v1/support` |
| Ticket detail | Get Ticket By ID | GET | `/api/v1/support/:id` |
| Reply to ticket | Reply To Ticket | POST | `/api/v1/support/:id/reply` |
| Kora Assistant chat | Send Message to Kora | POST | `/api/v1/kora-assistant/message` |

### Screen 27: Partner Settings
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Profile & Account form | Get Profile | GET | `/api/v1/users/profile` |
| Save Changes | Update Profile | PUT | `/api/v1/users/profile` |
| Change Password | Change Password | PATCH | `/api/v1/users/change-password` |
| Update Payout Method | Get Payouts | GET | `/api/v1/earnings/payouts` |
| Logout | Logout | POST | `/api/v1/auth/logout` |

---

## ROLE: ADMIN (System Administrator)

### Screen 28: Admin Dashboard
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Customers card | Get Dashboard Stats | GET | `/api/v1/admin/dashboard` |
| Active Customers card | Get Dashboard Stats | GET | `/api/v1/admin/dashboard` |
| Total Revenue card | Get Dashboard Stats | GET | `/api/v1/admin/dashboard` |
| Monthly Revenue card | Get Dashboard Stats | GET | `/api/v1/admin/dashboard` |
| Total Leads card | Get Dashboard Stats | GET | `/api/v1/admin/dashboard` |
| Conversion Rate card | Get Dashboard Stats | GET | `/api/v1/admin/dashboard` |
| Revenue Overview chart | Get Revenue By Period | GET | `/api/v1/analytics/revenue` |
| Leads Funnel chart | Get Sales Funnel | GET | `/api/v1/analytics/funnel` |
| Top Performing Partners table | Get Partner Performance Table | GET | `/api/v1/analytics/partners` |
| Recent Activity feed | Get System Activity | GET | `/api/v1/admin/activity` |
| Kora Assistant chat | Send Message to Kora | POST | `/api/v1/kora-assistant/message` |

### Screen 29: Admin AI Assistant Page
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Send message | Send Message to Kora | POST | `/api/v1/kora-assistant/message` |
| Quick prompts (top partners, etc.) | Send Message to Kora | POST | `/api/v1/kora-assistant/message` |
| Recent conversations | Get Conversation History | GET | `/api/v1/kora-assistant/history` |
| Smart Suggestions | Get Smart Suggestions | GET | `/api/v1/kora-assistant/suggestions` |

### Screen 30: Admin Calendar
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Calendar week view | Get Calendar Events | GET | `/api/v1/calendar?startDate=&endDate=` |
| Team Calendars | Get Appointments By Employee | GET | `/api/v1/appointments/employee/:employeeId` |
| Kora Insights | Get Calendar Insights | GET | `/api/v1/calendar/insights` |
| + Create Appointment | Create Appointment | POST | `/api/v1/appointments` |

### Screen 31: Admin Activity Log
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Activities stat | Get Activity Stats | GET | `/api/v1/activity/stats` |
| User Actions stat | Get Activity Stats | GET | `/api/v1/activity/stats` |
| System Events stat | Get Activity Stats | GET | `/api/v1/activity/stats` |
| Automations stat | Get Activity Stats | GET | `/api/v1/activity/stats` |
| Activity table | Get Activity Feed | GET | `/api/v1/activity` |
| Filter by type/user | Filter Activity | GET | `/api/v1/activity/filter` |
| Live Activity Feed panel | Get Activity Feed | GET | `/api/v1/activity?page=1&limit=5` |
| Export activity | Export Activity | GET | `/api/v1/activity/export` |

### Screen 32: Admin Inbox
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Conversations | Get Conversations | GET | `/api/v1/inbox` |
| Send message | Send Message | POST | `/api/v1/inbox` |
| Mark as read | Mark As Read | PATCH | `/api/v1/inbox/:id/read` |

### Screen 33: Admin Leads
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| All Leads count | Get All Leads | GET | `/api/v1/leads` |
| Leads table | Get All Leads | GET | `/api/v1/leads` |
| + Add Lead | Create Lead | POST | `/api/v1/leads` |
| Lead Overview chart | Get All Leads | GET | `/api/v1/leads` |
| Lead Sources breakdown | Get All Leads | GET | `/api/v1/leads` |
| Top Owners table | Get Partner Performance Table | GET | `/api/v1/analytics/partners` |

### Screen 34: Admin Lead Generator
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Generate Leads form | Generate Leads (AI) | POST | `/api/v1/leads/generate` |
| Generated leads list | Get All Leads | GET | `/api/v1/leads?source=lead_generator` |
| Map view | Get Territory Leads | GET | `/api/v1/territories/:id/leads` |

### Screen 35: Admin Customers
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Customers | Get All Customers | GET | `/api/v1/customers` |
| Customers table | Get All Customers | GET | `/api/v1/customers` |
| Customer Details panel | Get Customer By ID | GET | `/api/v1/customers/:id` |
| Add Customer | Create Customer | POST | `/api/v1/customers` |
| Import Customers | Import Customers | POST | `/api/v1/customers/import` |

### Screen 36: Partners Management
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Partners stat | Get All Partners | GET | `/api/v1/partners` |
| Active Partners stat | Get All Partners | GET | `/api/v1/partners` |
| Partners table (empty state) | Get All Partners | GET | `/api/v1/partners` |
| + Add Partner button | Create Partner | POST | `/api/v1/partners` |
| Partner Overview donut | Get All Partners | GET | `/api/v1/partners` |
| Top Partners list | Get Partner Performance Table | GET | `/api/v1/analytics/partners` |
| Import Partners | (bulk create) | POST | `/api/v1/partners` |
| Partner Tiers | Update Partner | PUT | `/api/v1/partners/:id` |

### Screen 37: Territories (Map View)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Territories stat | Get All Territories | GET | `/api/v1/territories` |
| Assigned Territories stat | Get All Territories | GET | `/api/v1/territories` |
| Total Leads stat | Get All Leads | GET | `/api/v1/leads` |
| Total Revenue stat | Get Analytics Dashboard | GET | `/api/v1/analytics/dashboard` |
| Territory map polygons | Get All Territories | GET | `/api/v1/territories` |
| Territory detail panel | Get Territory By ID | GET | `/api/v1/territories/:id` |
| Territories table | Get All Territories | GET | `/api/v1/territories` |
| + Create Territory | Create Territory | POST | `/api/v1/territories` |
| Edit Boundary | Update Territory | PUT | `/api/v1/territories/:id` |
| Assign Partner | Assign Territory To Partner | PATCH | `/api/v1/partners/:id/assign-territory` |
| Delete Territory | Delete Territory | DELETE | `/api/v1/territories/:id` |

### Screen 38: Sales Analytics
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Total Revenue card | Get Analytics Dashboard | GET | `/api/v1/analytics/dashboard` |
| Conversion Rate card | Get Analytics Dashboard | GET | `/api/v1/analytics/dashboard` |
| Avg Deal Value card | Get Analytics Dashboard | GET | `/api/v1/analytics/dashboard` |
| Performance Over Time chart | Get Revenue By Period | GET | `/api/v1/analytics/revenue?period=30d` |
| Sales Funnel chart | Get Sales Funnel | GET | `/api/v1/analytics/funnel` |
| Performance by Partner table | Get Partner Performance Table | GET | `/api/v1/analytics/partners` |
| Performance by Territory table | Get Territory Performance | GET | `/api/v1/analytics/territories` |
| Top Performing Partner card | Get Top Performers | GET | `/api/v1/analytics/top-performers` |
| Conversion Trends | Get Conversion Trends | GET | `/api/v1/analytics/trends` |
| Export button | Export Analytics Report | GET | `/api/v1/analytics/export` |
| AI Insights panel | Get Smart Suggestions | GET | `/api/v1/kora-assistant/suggestions` |

### Screen 39: Workflows
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Partner Management workflows | Get All Workflows | GET | `/api/v1/workflows` |
| Create Partner workflow | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Assign Territory workflow | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Reassign Partner workflow | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Customer Management workflows | Get All Workflows | GET | `/api/v1/workflows` |
| Create Customer workflow | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Reset Password workflow | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Unlock Account workflow | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Sales Control workflows | Get All Workflows | GET | `/api/v1/workflows` |
| Reassign Leads workflow | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Bulk Assign Leads workflow | Execute Workflow | POST | `/api/v1/workflows/execute` |
| Territory Control workflows | Get All Workflows | GET | `/api/v1/workflows` |
| System Operations workflows | Get All Workflows | GET | `/api/v1/workflows` |
| Support Actions workflows | Get All Workflows | GET | `/api/v1/workflows` |
| Workflow Activity panel | Get Workflow History | GET | `/api/v1/workflows/history` |
| Workflow Stats | Get Workflow Stats | GET | `/api/v1/workflows/stats` |
| + Create Workflow button | Create Custom Workflow | POST | `/api/v1/workflows` |
| Pending Approvals count | Get Approval Stats | GET | `/api/v1/approvals/stats` |

### Screen 40: Approvals
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Pending count tab | Get Pending Approvals | GET | `/api/v1/approvals` |
| Approved count tab | Get Approval History | GET | `/api/v1/approvals/history` |
| Rejected count tab | Get Approval History | GET | `/api/v1/approvals/history` |
| Approvals table | Get Pending Approvals | GET | `/api/v1/approvals` |
| Approve button | Approve Item | PATCH | `/api/v1/approvals/:id/approve` |
| Reject button | Reject Item | PATCH | `/api/v1/approvals/:id/reject` |
| Approval Overview donut | Get Approval Stats | GET | `/api/v1/approvals/stats` |
| Quick Filters | Get Pending Approvals (filtered) | GET | `/api/v1/approvals?type=plan_change` |
| Bulk Approve | Bulk Approve | POST | `/api/v1/approvals/bulk` |
| Recent Activity | Get Approval History | GET | `/api/v1/approvals/history` |

### Screen 41: Admin Support
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| All Requests count | Get All Tickets | GET | `/api/v1/support` |
| Open/In Progress/Pending tabs | Get All Tickets (filtered) | GET | `/api/v1/support?status=open` |
| Tickets list | Get All Tickets | GET | `/api/v1/support` |
| Ticket detail chat | Get Ticket By ID | GET | `/api/v1/support/:id` |
| Reply to ticket | Reply To Ticket | POST | `/api/v1/support/:id/reply` |
| Update ticket status | Update Ticket | PUT | `/api/v1/support/:id` |
| Close ticket | Close Ticket | PATCH | `/api/v1/support/:id/close` |
| Assign to agent | Assign Ticket To Agent | PATCH | `/api/v1/support/:id/assign` |
| Ticket Stats panel | Get Ticket Stats | GET | `/api/v1/support/stats` |
| Kora AI suggestions | Send Message to Kora | POST | `/api/v1/kora-assistant/message` |
| + Create Ticket | Create Ticket | POST | `/api/v1/support` |

### Screen 42: Admin Settings
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| General Settings form | Get Platform Settings | GET | `/api/v1/admin/settings` |
| Account Information | Get Profile | GET | `/api/v1/users/profile` |
| Save Changes | Update Profile | PUT | `/api/v1/users/profile` |
| All Users list | Get All Users | GET | `/api/v1/admin/users` |
| Update User Role | Update User Role | PATCH | `/api/v1/admin/users/:id/role` |
| Suspend User | Suspend User | PATCH | `/api/v1/admin/users/:id/suspend` |
| Delete User | Delete User | DELETE | `/api/v1/admin/users/:id` |

---

## AUTH SCREENS (All Roles)

### Screen 43: Login
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Login form submit | Login | POST | `/api/v1/auth/login` |
| Forgot password link | Forgot Password | POST | `/api/v1/auth/forgot-password` |

### Screen 44: Register
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Register form submit | Register | POST | `/api/v1/auth/register` |

### Screen 45: OTP Verification
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Submit OTP | Verify Email | POST | `/api/v1/auth/verify-email` |
| Resend OTP | Resend OTP | POST | `/api/v1/auth/resend-otp` |

### Screen 46: Forgot Password Flow
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Enter email | Forgot Password | POST | `/api/v1/auth/forgot-password` |
| Enter OTP | Verify Reset OTP | POST | `/api/v1/auth/verify-reset-otp` |
| Enter new password | Reset Password | PATCH | `/api/v1/auth/reset-password` |

### Screen 47: Notifications Bell (all screens)
| UI Element | API | Method | Endpoint |
|---|---|---|---|
| Notification count badge | Get Notifications (unread) | GET | `/api/v1/notifications?isRead=false` |
| Notification dropdown list | Get Notifications | GET | `/api/v1/notifications` |
| Mark single read | Mark Notification Read | PATCH | `/api/v1/notifications/:id/read` |
| Mark all read | Mark All Read | PATCH | `/api/v1/notifications/read-all` |

