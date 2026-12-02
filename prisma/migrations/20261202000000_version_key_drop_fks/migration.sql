-- DropForeignKey
ALTER TABLE "accountings" DROP CONSTRAINT "accountings_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "accountings" DROP CONSTRAINT "accountings_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "accountings" DROP CONSTRAINT "accountings_appointment_id_fkey";

-- DropForeignKey
ALTER TABLE "activities" DROP CONSTRAINT "activities_user_id_fkey";

-- DropForeignKey
ALTER TABLE "aidatastores" DROP CONSTRAINT "aidatastores_userId_fkey";

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_org_id_fkey";

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_service_id_fkey";

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_bookingAttempt_id_fkey";

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_client_fkey";

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_customer_fkey";

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_employee_fkey";

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_cancelledBy_fkey";

-- DropForeignKey
ALTER TABLE "approvals" DROP CONSTRAINT "approvals_requester_id_fkey";

-- DropForeignKey
ALTER TABLE "approvals" DROP CONSTRAINT "approvals_approved_by_admin_id_fkey";

-- DropForeignKey
ALTER TABLE "attendances" DROP CONSTRAINT "attendances_org_id_fkey";

-- DropForeignKey
ALTER TABLE "attendances" DROP CONSTRAINT "attendances_userId_fkey";

-- DropForeignKey
ALTER TABLE "blocks" DROP CONSTRAINT "blocks_employee_fkey";

-- DropForeignKey
ALTER TABLE "blocks" DROP CONSTRAINT "blocks_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "businesshelpfeedbacks" DROP CONSTRAINT "businesshelpfeedbacks_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "businesssetups" DROP CONSTRAINT "businesssetups_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "businesssupportattachments" DROP CONSTRAINT "businesssupportattachments_ticket_id_fkey";

-- DropForeignKey
ALTER TABLE "businesssupportattachments" DROP CONSTRAINT "businesssupportattachments_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "calendars" DROP CONSTRAINT "calendars_user_id_fkey";

-- DropForeignKey
ALTER TABLE "calendars" DROP CONSTRAINT "calendars_related_appointment_id_fkey";

-- DropForeignKey
ALTER TABLE "calendars" DROP CONSTRAINT "calendars_related_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "calendars" DROP CONSTRAINT "calendars_related_employee_id_fkey";

-- DropForeignKey
ALTER TABLE "calls" DROP CONSTRAINT "calls_caller_fkey";

-- DropForeignKey
ALTER TABLE "calls" DROP CONSTRAINT "calls_receiver_fkey";

-- DropForeignKey
ALTER TABLE "calls" DROP CONSTRAINT "calls_chatId_fkey";

-- DropForeignKey
ALTER TABLE "chats" DROP CONSTRAINT "chats_org_id_fkey";

-- DropForeignKey
ALTER TABLE "chats" DROP CONSTRAINT "chats_claimedBy_fkey";

-- DropForeignKey
ALTER TABLE "chats" DROP CONSTRAINT "chats_lastMessage_fkey";

-- DropForeignKey
ALTER TABLE "customers" DROP CONSTRAINT "customers_org_id_fkey";

-- DropForeignKey
ALTER TABLE "customers" DROP CONSTRAINT "customers_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "customers" DROP CONSTRAINT "customers_partner_id_fkey";

-- DropForeignKey
ALTER TABLE "deals" DROP CONSTRAINT "deals_partner_id_fkey";

-- DropForeignKey
ALTER TABLE "deals" DROP CONSTRAINT "deals_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "earnings" DROP CONSTRAINT "earnings_partner_id_fkey";

-- DropForeignKey
ALTER TABLE "earnings" DROP CONSTRAINT "earnings_deal_id_fkey";

-- DropForeignKey
ALTER TABLE "earnings" DROP CONSTRAINT "earnings_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "earnings" DROP CONSTRAINT "earnings_plan_id_fkey";

-- DropForeignKey
ALTER TABLE "employees" DROP CONSTRAINT "employees_userId_fkey";

-- DropForeignKey
ALTER TABLE "employees" DROP CONSTRAINT "employees_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "folders" DROP CONSTRAINT "folders_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "freeslots" DROP CONSTRAINT "freeslots_employees_id_fkey";

-- DropForeignKey
ALTER TABLE "freeslots" DROP CONSTRAINT "freeslots_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "inboxes" DROP CONSTRAINT "inboxes_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "koraagentconversations" DROP CONSTRAINT "koraagentconversations_user_id_fkey";

-- DropForeignKey
ALTER TABLE "koragos" DROP CONSTRAINT "koragos_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "koragos" DROP CONSTRAINT "koragos_old_employee_id_fkey";

-- DropForeignKey
ALTER TABLE "leads" DROP CONSTRAINT "leads_org_id_fkey";

-- DropForeignKey
ALTER TABLE "leads" DROP CONSTRAINT "leads_converted_to_org_id_fkey";

-- DropForeignKey
ALTER TABLE "leads" DROP CONSTRAINT "leads_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "leads" DROP CONSTRAINT "leads_territory_id_fkey";

-- DropForeignKey
ALTER TABLE "leads" DROP CONSTRAINT "leads_converted_to_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "leaves" DROP CONSTRAINT "leaves_user_fkey";

-- DropForeignKey
ALTER TABLE "leaves" DROP CONSTRAINT "leaves_reviewedBy_fkey";

-- DropForeignKey
ALTER TABLE "leavebalances" DROP CONSTRAINT "leavebalances_user_fkey";

-- DropForeignKey
ALTER TABLE "mails" DROP CONSTRAINT "mails_org_id_fkey";

-- DropForeignKey
ALTER TABLE "mails" DROP CONSTRAINT "mails_from_fkey";

-- DropForeignKey
ALTER TABLE "messages" DROP CONSTRAINT "messages_chatId_fkey";

-- DropForeignKey
ALTER TABLE "messages" DROP CONSTRAINT "messages_sender_fkey";

-- DropForeignKey
ALTER TABLE "messages" DROP CONSTRAINT "messages_replyTo_fkey";

-- DropForeignKey
ALTER TABLE "mobileappsettings" DROP CONSTRAINT "mobileappsettings_user_id_fkey";

-- DropForeignKey
ALTER TABLE "mobilebugreports" DROP CONSTRAINT "mobilebugreports_user_id_fkey";

-- DropForeignKey
ALTER TABLE "mobilebugreports" DROP CONSTRAINT "mobilebugreports_org_id_fkey";

-- DropForeignKey
ALTER TABLE "mobilefeedstates" DROP CONSTRAINT "mobilefeedstates_user_id_fkey";

-- DropForeignKey
ALTER TABLE "mobilefeedstates" DROP CONSTRAINT "mobilefeedstates_org_id_fkey";

-- DropForeignKey
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_recipient_fkey";

-- DropForeignKey
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_sender_fkey";

-- DropForeignKey
ALTER TABLE "nvaccessrequests" DROP CONSTRAINT "nvaccessrequests_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvaccessrequests" DROP CONSTRAINT "nvaccessrequests_requested_by_fkey";

-- DropForeignKey
ALTER TABLE "nvaccessrequests" DROP CONSTRAINT "nvaccessrequests_service_id_fkey";

-- DropForeignKey
ALTER TABLE "nvaccessrequests" DROP CONSTRAINT "nvaccessrequests_environment_id_fkey";

-- DropForeignKey
ALTER TABLE "nvactions" DROP CONSTRAINT "nvactions_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvactions" DROP CONSTRAINT "nvactions_requested_by_id_fkey";

-- DropForeignKey
ALTER TABLE "nvactions" DROP CONSTRAINT "nvactions_conversation_id_fkey";

-- DropForeignKey
ALTER TABLE "nvactions" DROP CONSTRAINT "nvactions_investigation_id_fkey";

-- DropForeignKey
ALTER TABLE "nvapikeys" DROP CONSTRAINT "nvapikeys_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvapprovals" DROP CONSTRAINT "nvapprovals_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvapprovals" DROP CONSTRAINT "nvapprovals_requestedBy_id_fkey";

-- DropForeignKey
ALTER TABLE "nvapprovals" DROP CONSTRAINT "nvapprovals_action_id_fkey";

-- DropForeignKey
ALTER TABLE "nvapprovals" DROP CONSTRAINT "nvapprovals_run_id_fkey";

-- DropForeignKey
ALTER TABLE "nvarticles" DROP CONSTRAINT "nvarticles_author_id_fkey";

-- DropForeignKey
ALTER TABLE "nvassessmentattempts" DROP CONSTRAINT "nvassessmentattempts_assignment_id_fkey";

-- DropForeignKey
ALTER TABLE "nvassessmentattempts" DROP CONSTRAINT "nvassessmentattempts_learner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvassets" DROP CONSTRAINT "nvassets_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvassets" DROP CONSTRAINT "nvassets_uploadedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvaudiences" DROP CONSTRAINT "nvaudiences_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvaudits" DROP CONSTRAINT "nvaudits_actor_id_fkey";

-- DropForeignKey
ALTER TABLE "nvauthsessions" DROP CONSTRAINT "nvauthsessions_user_id_fkey";

-- DropForeignKey
ALTER TABLE "nvautomations" DROP CONSTRAINT "nvautomations_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvautomations" DROP CONSTRAINT "nvautomations_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvautomationruns" DROP CONSTRAINT "nvautomationruns_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvautomationruns" DROP CONSTRAINT "nvautomationruns_event_id_fkey";

-- DropForeignKey
ALTER TABLE "nvautomationruns" DROP CONSTRAINT "nvautomationruns_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvautomationruns" DROP CONSTRAINT "nvautomationruns_automation_id_fkey";

-- DropForeignKey
ALTER TABLE "nvavailabilityrules" DROP CONSTRAINT "nvavailabilityrules_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvavailabilityrules" DROP CONSTRAINT "nvavailabilityrules_staff_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbillingchanges" DROP CONSTRAINT "nvbillingchanges_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbillingchanges" DROP CONSTRAINT "nvbillingchanges_actor_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbillingpolicies" DROP CONSTRAINT "nvbillingpolicies_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbillingpolicies" DROP CONSTRAINT "nvbillingpolicies_overageConsentBy_fkey";

-- DropForeignKey
ALTER TABLE "nvblogposts" DROP CONSTRAINT "nvblogposts_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvblogposts" DROP CONSTRAINT "nvblogposts_author_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbookingattempts" DROP CONSTRAINT "nvbookingattempts_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbookingattempts" DROP CONSTRAINT "nvbookingattempts_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbookingattempts" DROP CONSTRAINT "nvbookingattempts_service_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbookingattempts" DROP CONSTRAINT "nvbookingattempts_staff_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbookingattempts" DROP CONSTRAINT "nvbookingattempts_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbookingattempts" DROP CONSTRAINT "nvbookingattempts_appointment_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbookingattempts" DROP CONSTRAINT "nvbookingattempts_payment_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbookingattempts" DROP CONSTRAINT "nvbookingattempts_request_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbrandkits" DROP CONSTRAINT "nvbrandkits_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinessinvoices" DROP CONSTRAINT "nvbusinessinvoices_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinessinvoices" DROP CONSTRAINT "nvbusinessinvoices_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinessinvoices" DROP CONSTRAINT "nvbusinessinvoices_originalInvoice_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinessinvoices" DROP CONSTRAINT "nvbusinessinvoices_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinessknowledges" DROP CONSTRAINT "nvbusinessknowledges_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesspayments" DROP CONSTRAINT "nvbusinesspayments_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesspayments" DROP CONSTRAINT "nvbusinesspayments_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesspayments" DROP CONSTRAINT "nvbusinesspayments_invoice_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesspayments" DROP CONSTRAINT "nvbusinesspayments_appointment_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesspayments" DROP CONSTRAINT "nvbusinesspayments_refundOf_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinessrequests" DROP CONSTRAINT "nvbusinessrequests_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinessrequests" DROP CONSTRAINT "nvbusinessrequests_requestedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesssupporters" DROP CONSTRAINT "nvbusinesssupporters_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesssupporters" DROP CONSTRAINT "nvbusinesssupporters_publishedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesssupporters" DROP CONSTRAINT "nvbusinesssupporters_updatedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesstasks" DROP CONSTRAINT "nvbusinesstasks_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesstasks" DROP CONSTRAINT "nvbusinesstasks_assignee_id_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesstasks" DROP CONSTRAINT "nvbusinesstasks_claimedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvbusinesstasks" DROP CONSTRAINT "nvbusinesstasks_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvcalendarevents" DROP CONSTRAINT "nvcalendarevents_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcampaigns" DROP CONSTRAINT "nvcampaigns_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcampaigns" DROP CONSTRAINT "nvcampaigns_audience_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcampaigns" DROP CONSTRAINT "nvcampaigns_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcampaigns" DROP CONSTRAINT "nvcampaigns_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcandidates" DROP CONSTRAINT "nvcandidates_job_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcases" DROP CONSTRAINT "nvcases_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcases" DROP CONSTRAINT "nvcases_user_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcases" DROP CONSTRAINT "nvcases_incident_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcases" DROP CONSTRAINT "nvcases_investigation_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcases" DROP CONSTRAINT "nvcases_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcertificates" DROP CONSTRAINT "nvcertificates_learner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcertificates" DROP CONSTRAINT "nvcertificates_assignment_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcertificates" DROP CONSTRAINT "nvcertificates_revokedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvchangedrafts" DROP CONSTRAINT "nvchangedrafts_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvchangedrafts" DROP CONSTRAINT "nvchangedrafts_service_id_fkey";

-- DropForeignKey
ALTER TABLE "nvchannelconversations" DROP CONSTRAINT "nvchannelconversations_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvchannelconversations" DROP CONSTRAINT "nvchannelconversations_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "nvchannelconversations" DROP CONSTRAINT "nvchannelconversations_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcollections" DROP CONSTRAINT "nvcollections_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcollections" DROP CONSTRAINT "nvcollections_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvcommissionrules" DROP CONSTRAINT "nvcommissionrules_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvcontentgaps" DROP CONSTRAINT "nvcontentgaps_article_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcontracts" DROP CONSTRAINT "nvcontracts_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvconversations" DROP CONSTRAINT "nvconversations_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvconversations" DROP CONSTRAINT "nvconversations_folder_id_fkey";

-- DropForeignKey
ALTER TABLE "nvconversations" DROP CONSTRAINT "nvconversations_investigation_id_fkey";

-- DropForeignKey
ALTER TABLE "nvconversations" DROP CONSTRAINT "nvconversations_action_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcourseversions" DROP CONSTRAINT "nvcourseversions_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcreditrequests" DROP CONSTRAINT "nvcreditrequests_case_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcreditrequests" DROP CONSTRAINT "nvcreditrequests_requested_by_fkey";

-- DropForeignKey
ALTER TABLE "nvcreditrequests" DROP CONSTRAINT "nvcreditrequests_decided_by_fkey";

-- DropForeignKey
ALTER TABLE "nvcustomerdocs" DROP CONSTRAINT "nvcustomerdocs_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcustomerdocs" DROP CONSTRAINT "nvcustomerdocs_uploadedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvcustomergroups" DROP CONSTRAINT "nvcustomergroups_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcustomerknowledges" DROP CONSTRAINT "nvcustomerknowledges_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcustomerknowledges" DROP CONSTRAINT "nvcustomerknowledges_verifiedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvcustomernotes" DROP CONSTRAINT "nvcustomernotes_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "nvcustomernotes" DROP CONSTRAINT "nvcustomernotes_author_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeliveryrequests" DROP CONSTRAINT "nvdeliveryrequests_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeliveryrequests" DROP CONSTRAINT "nvdeliveryrequests_requested_by_fkey";

-- DropForeignKey
ALTER TABLE "nvdeliveryrequests" DROP CONSTRAINT "nvdeliveryrequests_service_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeliveryrequests" DROP CONSTRAINT "nvdeliveryrequests_environment_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeliveryrequests" DROP CONSTRAINT "nvdeliveryrequests_change_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeliveryrequests" DROP CONSTRAINT "nvdeliveryrequests_release_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdepartments" DROP CONSTRAINT "nvdepartments_lead_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdepartments" DROP CONSTRAINT "nvdepartments_parent_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeployments" DROP CONSTRAINT "nvdeployments_service_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeployments" DROP CONSTRAINT "nvdeployments_release_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeployments" DROP CONSTRAINT "nvdeployments_environment_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeployments" DROP CONSTRAINT "nvdeployments_deployedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvdeployments" DROP CONSTRAINT "nvdeployments_rollbackOf_fkey";

-- DropForeignKey
ALTER TABLE "nvdeskshifts" DROP CONSTRAINT "nvdeskshifts_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeskshifts" DROP CONSTRAINT "nvdeskshifts_operator_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeskshifts" DROP CONSTRAINT "nvdeskshifts_acceptedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvdeveloperarticlefeedbacks" DROP CONSTRAINT "nvdeveloperarticlefeedbacks_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeveloperarticlefeedbacks" DROP CONSTRAINT "nvdeveloperarticlefeedbacks_article_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdevelopercoachings" DROP CONSTRAINT "nvdevelopercoachings_lead_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdevelopercoachings" DROP CONSTRAINT "nvdevelopercoachings_member_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdeveloperhelprequests" DROP CONSTRAINT "nvdeveloperhelprequests_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdiagnosticruns" DROP CONSTRAINT "nvdiagnosticruns_case_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdiagnosticruns" DROP CONSTRAINT "nvdiagnosticruns_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdomains" DROP CONSTRAINT "nvdomains_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvdomainevents" DROP CONSTRAINT "nvdomainevents_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvemailcampaigns" DROP CONSTRAINT "nvemailcampaigns_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvemailcampaigns" DROP CONSTRAINT "nvemailcampaigns_audience_id_fkey";

-- DropForeignKey
ALTER TABLE "nvemailcampaigns" DROP CONSTRAINT "nvemailcampaigns_campaign_id_fkey";

-- DropForeignKey
ALTER TABLE "nvenvironments" DROP CONSTRAINT "nvenvironments_currentRelease_id_fkey";

-- DropForeignKey
ALTER TABLE "nvescalations" DROP CONSTRAINT "nvescalations_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvescalations" DROP CONSTRAINT "nvescalations_conversation_id_fkey";

-- DropForeignKey
ALTER TABLE "nvescalations" DROP CONSTRAINT "nvescalations_supportOwner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvescalations" DROP CONSTRAINT "nvescalations_targetOwner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvescalations" DROP CONSTRAINT "nvescalations_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvexpenses" DROP CONSTRAINT "nvexpenses_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvexpenses" DROP CONSTRAINT "nvexpenses_transaction_id_fkey";

-- DropForeignKey
ALTER TABLE "nvexpenses" DROP CONSTRAINT "nvexpenses_approvedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvexpenses" DROP CONSTRAINT "nvexpenses_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvfinanceperiods" DROP CONSTRAINT "nvfinanceperiods_closedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvfolders" DROP CONSTRAINT "nvfolders_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvincidents" DROP CONSTRAINT "nvincidents_commander_id_fkey";

-- DropForeignKey
ALTER TABLE "nvinvestigations" DROP CONSTRAINT "nvinvestigations_conversation_id_fkey";

-- DropForeignKey
ALTER TABLE "nvinvestigations" DROP CONSTRAINT "nvinvestigations_case_id_fkey";

-- DropForeignKey
ALTER TABLE "nvinvestigations" DROP CONSTRAINT "nvinvestigations_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvinvoices" DROP CONSTRAINT "nvinvoices_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvinvoices" DROP CONSTRAINT "nvinvoices_partner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvjobopenings" DROP CONSTRAINT "nvjobopenings_department_id_fkey";

-- DropForeignKey
ALTER TABLE "nvjobopenings" DROP CONSTRAINT "nvjobopenings_hiringManager_id_fkey";

-- DropForeignKey
ALTER TABLE "nvknowledges" DROP CONSTRAINT "nvknowledges_source_id_fkey";

-- DropForeignKey
ALTER TABLE "nvknowledges" DROP CONSTRAINT "nvknowledges_addedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvknowledges" DROP CONSTRAINT "nvknowledges_reviewedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvknowledgesources" DROP CONSTRAINT "nvknowledgesources_addedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvleadactivities" DROP CONSTRAINT "nvleadactivities_lead_id_fkey";

-- DropForeignKey
ALTER TABLE "nvleadactivities" DROP CONSTRAINT "nvleadactivities_actor_id_fkey";

-- DropForeignKey
ALTER TABLE "nvleadoffers" DROP CONSTRAINT "nvleadoffers_previous_id_fkey";

-- DropForeignKey
ALTER TABLE "nvleadoffers" DROP CONSTRAINT "nvleadoffers_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvleadoffers" DROP CONSTRAINT "nvleadoffers_lead_id_fkey";

-- DropForeignKey
ALTER TABLE "nvleadoffers" DROP CONSTRAINT "nvleadoffers_plan_id_fkey";

-- DropForeignKey
ALTER TABLE "nvleadoffers" DROP CONSTRAINT "nvleadoffers_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvlearningassignments" DROP CONSTRAINT "nvlearningassignments_learner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvlearningassignments" DROP CONSTRAINT "nvlearningassignments_course_id_fkey";

-- DropForeignKey
ALTER TABLE "nvlearningassignments" DROP CONSTRAINT "nvlearningassignments_assignedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvlearningassignments" DROP CONSTRAINT "nvlearningassignments_certificate_id_fkey";

-- DropForeignKey
ALTER TABLE "nvliveevents" DROP CONSTRAINT "nvliveevents_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvlivesessions" DROP CONSTRAINT "nvlivesessions_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvlivesessions" DROP CONSTRAINT "nvlivesessions_agent_id_fkey";

-- DropForeignKey
ALTER TABLE "nvlivesessions" DROP CONSTRAINT "nvlivesessions_incident_id_fkey";

-- DropForeignKey
ALTER TABLE "nvmemberships" DROP CONSTRAINT "nvmemberships_user_id_fkey";

-- DropForeignKey
ALTER TABLE "nvmemberships" DROP CONSTRAINT "nvmemberships_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvmemberships" DROP CONSTRAINT "nvmemberships_invitedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvofficedocs" DROP CONSTRAINT "nvofficedocs_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvofficedocs" DROP CONSTRAINT "nvofficedocs_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvofficedocs" DROP CONSTRAINT "nvofficedocs_lastEditedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvonboardings" DROP CONSTRAINT "nvonboardings_member_id_fkey";

-- DropForeignKey
ALTER TABLE "nvorgactivities" DROP CONSTRAINT "nvorgactivities_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvorgactivities" DROP CONSTRAINT "nvorgactivities_actor_id_fkey";

-- DropForeignKey
ALTER TABLE "nvorganizations" DROP CONSTRAINT "nvorganizations_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvorganizations" DROP CONSTRAINT "nvorganizations_plan_id_fkey";

-- DropForeignKey
ALTER TABLE "nvorganizations" DROP CONSTRAINT "nvorganizations_referredByPartner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvoutboxes" DROP CONSTRAINT "nvoutboxes_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvoutboxes" DROP CONSTRAINT "nvoutboxes_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvpartnerportfolios" DROP CONSTRAINT "nvpartnerportfolios_partner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpartnerportfolios" DROP CONSTRAINT "nvpartnerportfolios_lead_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpartnerportfolios" DROP CONSTRAINT "nvpartnerportfolios_primary_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpartnerportfolios" DROP CONSTRAINT "nvpartnerportfolios_secondary_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpayouts" DROP CONSTRAINT "nvpayouts_partner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpayouts" DROP CONSTRAINT "nvpayouts_rule_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpayouts" DROP CONSTRAINT "nvpayouts_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpayouts" DROP CONSTRAINT "nvpayouts_approvedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvpayouts" DROP CONSTRAINT "nvpayouts_transaction_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeopleassignments" DROP CONSTRAINT "nvpeopleassignments_actor_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeopleassignments" DROP CONSTRAINT "nvpeopleassignments_grantedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvpeoplecoachings" DROP CONSTRAINT "nvpeoplecoachings_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeoplecoachings" DROP CONSTRAINT "nvpeoplecoachings_member_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeoplecoverages" DROP CONSTRAINT "nvpeoplecoverages_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeoplecoverages" DROP CONSTRAINT "nvpeoplecoverages_primary_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeoplecoverages" DROP CONSTRAINT "nvpeoplecoverages_backup_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeoplehelpfeedbacks" DROP CONSTRAINT "nvpeoplehelpfeedbacks_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeoplehelpfeedbacks" DROP CONSTRAINT "nvpeoplehelpfeedbacks_article_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeoplerequests" DROP CONSTRAINT "nvpeoplerequests_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeoplerequests" DROP CONSTRAINT "nvpeoplerequests_member_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpeoplerequests" DROP CONSTRAINT "nvpeoplerequests_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvperformancereviews" DROP CONSTRAINT "nvperformancereviews_member_id_fkey";

-- DropForeignKey
ALTER TABLE "nvperformancereviews" DROP CONSTRAINT "nvperformancereviews_reviewer_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpersonalmemories" DROP CONSTRAINT "nvpersonalmemories_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvportalchallenges" DROP CONSTRAINT "nvportalchallenges_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvportalchallenges" DROP CONSTRAINT "nvportalchallenges_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "nvprivacyrequests" DROP CONSTRAINT "nvprivacyrequests_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvprivacyrequests" DROP CONSTRAINT "nvprivacyrequests_handledBy_fkey";

-- DropForeignKey
ALTER TABLE "nvproducts" DROP CONSTRAINT "nvproducts_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvproviderevents" DROP CONSTRAINT "nvproviderevents_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpurchaseorders" DROP CONSTRAINT "nvpurchaseorders_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpurchaseorders" DROP CONSTRAINT "nvpurchaseorders_supplier_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpurchaseorders" DROP CONSTRAINT "nvpurchaseorders_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvpurchaseorders" DROP CONSTRAINT "nvpurchaseorders_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvqualityreviews" DROP CONSTRAINT "nvqualityreviews_conversation_id_fkey";

-- DropForeignKey
ALTER TABLE "nvqualityreviews" DROP CONSTRAINT "nvqualityreviews_agent_id_fkey";

-- DropForeignKey
ALTER TABLE "nvqualityreviews" DROP CONSTRAINT "nvqualityreviews_reviewer_id_fkey";

-- DropForeignKey
ALTER TABLE "nvqueueitems" DROP CONSTRAINT "nvqueueitems_queue_id_fkey";

-- DropForeignKey
ALTER TABLE "nvqueueitems" DROP CONSTRAINT "nvqueueitems_case_id_fkey";

-- DropForeignKey
ALTER TABLE "nvqueueitems" DROP CONSTRAINT "nvqueueitems_conversation_id_fkey";

-- DropForeignKey
ALTER TABLE "nvqueueitems" DROP CONSTRAINT "nvqueueitems_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvqueueitems" DROP CONSTRAINT "nvqueueitems_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvqueueitems" DROP CONSTRAINT "nvqueueitems_offeredTo_fkey";

-- DropForeignKey
ALTER TABLE "nvredirects" DROP CONSTRAINT "nvredirects_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvrefunds" DROP CONSTRAINT "nvrefunds_invoice_id_fkey";

-- DropForeignKey
ALTER TABLE "nvrefunds" DROP CONSTRAINT "nvrefunds_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvrefunds" DROP CONSTRAINT "nvrefunds_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvrefunds" DROP CONSTRAINT "nvrefunds_requestedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvreleases" DROP CONSTRAINT "nvreleases_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvreservationblocks" DROP CONSTRAINT "nvreservationblocks_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvreservationblocks" DROP CONSTRAINT "nvreservationblocks_staff_id_fkey";

-- DropForeignKey
ALTER TABLE "nvreservationblocks" DROP CONSTRAINT "nvreservationblocks_attempt_id_fkey";

-- DropForeignKey
ALTER TABLE "nvreservationblocks" DROP CONSTRAINT "nvreservationblocks_appointment_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsalesaccruals" DROP CONSTRAINT "nvsalesaccruals_partner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsalesaccruals" DROP CONSTRAINT "nvsalesaccruals_lead_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsalesaccruals" DROP CONSTRAINT "nvsalesaccruals_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsalesaccruals" DROP CONSTRAINT "nvsalesaccruals_rule_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsalesaccruals" DROP CONSTRAINT "nvsalesaccruals_payout_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsalespreferences" DROP CONSTRAINT "nvsalespreferences_user_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsalesrequests" DROP CONSTRAINT "nvsalesrequests_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvserviceownerships" DROP CONSTRAINT "nvserviceownerships_service_id_fkey";

-- DropForeignKey
ALTER TABLE "nvserviceownerships" DROP CONSTRAINT "nvserviceownerships_lead_id_fkey";

-- DropForeignKey
ALTER TABLE "nvserviceownerships" DROP CONSTRAINT "nvserviceownerships_primary_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsettings" DROP CONSTRAINT "nvsettings_lastUpdatedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvsiteorders" DROP CONSTRAINT "nvsiteorders_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsitepages" DROP CONSTRAINT "nvsitepages_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsiteproducts" DROP CONSTRAINT "nvsiteproducts_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsiteservices" DROP CONSTRAINT "nvsiteservices_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsocialaccounts" DROP CONSTRAINT "nvsocialaccounts_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsocialposts" DROP CONSTRAINT "nvsocialposts_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsocialposts" DROP CONSTRAINT "nvsocialposts_campaign_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsocialposts" DROP CONSTRAINT "nvsocialposts_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvstocks" DROP CONSTRAINT "nvstocks_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvstocks" DROP CONSTRAINT "nvstocks_product_id_fkey";

-- DropForeignKey
ALTER TABLE "nvstockmovements" DROP CONSTRAINT "nvstockmovements_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvstockmovements" DROP CONSTRAINT "nvstockmovements_product_id_fkey";

-- DropForeignKey
ALTER TABLE "nvstockmovements" DROP CONSTRAINT "nvstockmovements_actor_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsuppliers" DROP CONSTRAINT "nvsuppliers_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsupportconversations" DROP CONSTRAINT "nvsupportconversations_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsupportconversations" DROP CONSTRAINT "nvsupportconversations_queue_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsupportconversations" DROP CONSTRAINT "nvsupportconversations_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsupportconversations" DROP CONSTRAINT "nvsupportconversations_escalation_id_fkey";

-- DropForeignKey
ALTER TABLE "nvsupportconversations" DROP CONSTRAINT "nvsupportconversations_ticket_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtasks" DROP CONSTRAINT "nvtasks_assignee_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtasks" DROP CONSTRAINT "nvtasks_assignedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvtasks" DROP CONSTRAINT "nvtasks_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvteammembers" DROP CONSTRAINT "nvteammembers_user_id_fkey";

-- DropForeignKey
ALTER TABLE "nvteammembers" DROP CONSTRAINT "nvteammembers_department_id_fkey";

-- DropForeignKey
ALTER TABLE "nvteammembers" DROP CONSTRAINT "nvteammembers_role_id_fkey";

-- DropForeignKey
ALTER TABLE "nvteammembers" DROP CONSTRAINT "nvteammembers_manager_id_fkey";

-- DropForeignKey
ALTER TABLE "nvteamprojects" DROP CONSTRAINT "nvteamprojects_lead_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtenantaccesses" DROP CONSTRAINT "nvtenantaccesses_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtenantaccesses" DROP CONSTRAINT "nvtenantaccesses_actor_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtenantaccesses" DROP CONSTRAINT "nvtenantaccesses_approvedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvtenantaccesses" DROP CONSTRAINT "nvtenantaccesses_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtenantaccesses" DROP CONSTRAINT "nvtenantaccesses_revokedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvtimecorrections" DROP CONSTRAINT "nvtimecorrections_user_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtimecorrections" DROP CONSTRAINT "nvtimecorrections_entry_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtimeentries" DROP CONSTRAINT "nvtimeentries_user_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtimeentries" DROP CONSTRAINT "nvtimeentries_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtimeoffs" DROP CONSTRAINT "nvtimeoffs_member_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtimeoffs" DROP CONSTRAINT "nvtimeoffs_decidedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvtimestates" DROP CONSTRAINT "nvtimestates_user_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtraces" DROP CONSTRAINT "nvtraces_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtraces" DROP CONSTRAINT "nvtraces_incident_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtransactions" DROP CONSTRAINT "nvtransactions_account_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtransactions" DROP CONSTRAINT "nvtransactions_invoice_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtransactions" DROP CONSTRAINT "nvtransactions_expense_id_fkey";

-- DropForeignKey
ALTER TABLE "nvtransactions" DROP CONSTRAINT "nvtransactions_payout_id_fkey";

-- DropForeignKey
ALTER TABLE "nvusagecounters" DROP CONSTRAINT "nvusagecounters_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvusageevents" DROP CONSTRAINT "nvusageevents_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvusagerecords" DROP CONSTRAINT "nvusagerecords_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebhooks" DROP CONSTRAINT "nvwebhooks_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsites" DROP CONSTRAINT "nvwebsites_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsites" DROP CONSTRAINT "nvwebsites_brandKit_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsites" DROP CONSTRAINT "nvwebsites_lastEditedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitecomments" DROP CONSTRAINT "nvwebsitecomments_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitecomments" DROP CONSTRAINT "nvwebsitecomments_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitecomments" DROP CONSTRAINT "nvwebsitecomments_page_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitecomments" DROP CONSTRAINT "nvwebsitecomments_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitemessages" DROP CONSTRAINT "nvwebsitemessages_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitemessages" DROP CONSTRAINT "nvwebsitemessages_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitemessages" DROP CONSTRAINT "nvwebsitemessages_page_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitemessages" DROP CONSTRAINT "nvwebsitemessages_proposal_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsiteproposals" DROP CONSTRAINT "nvwebsiteproposals_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsiteproposals" DROP CONSTRAINT "nvwebsiteproposals_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsiteproposals" DROP CONSTRAINT "nvwebsiteproposals_page_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsiteproposals" DROP CONSTRAINT "nvwebsiteproposals_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitereleases" DROP CONSTRAINT "nvwebsitereleases_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitereleases" DROP CONSTRAINT "nvwebsitereleases_website_id_fkey";

-- DropForeignKey
ALTER TABLE "nvwebsitereleases" DROP CONSTRAINT "nvwebsitereleases_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "nvworkflowruns" DROP CONSTRAINT "nvworkflowruns_org_id_fkey";

-- DropForeignKey
ALTER TABLE "nvworkflowruns" DROP CONSTRAINT "nvworkflowruns_initiatedBy_fkey";

-- DropForeignKey
ALTER TABLE "nvworkflowruns" DROP CONSTRAINT "nvworkflowruns_approval_id_fkey";

-- DropForeignKey
ALTER TABLE "ownercustomfields" DROP CONSTRAINT "ownercustomfields_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "ownercustomfieldvalues" DROP CONSTRAINT "ownercustomfieldvalues_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "ownerdatajobs" DROP CONSTRAINT "ownerdatajobs_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "ownerprivacyrequests" DROP CONSTRAINT "ownerprivacyrequests_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "ownersettings" DROP CONSTRAINT "ownersettings_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "ownersettingsaudits" DROP CONSTRAINT "ownersettingsaudits_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "platformsettings" DROP CONSTRAINT "platformsettings_lastUpdatedBy_fkey";

-- DropForeignKey
ALTER TABLE "requests" DROP CONSTRAINT "requests_employees_id_fkey";

-- DropForeignKey
ALTER TABLE "requests" DROP CONSTRAINT "requests_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "salepartners" DROP CONSTRAINT "salepartners_userId_fkey";

-- DropForeignKey
ALTER TABLE "salepartners" DROP CONSTRAINT "salepartners_territory_id_fkey";

-- DropForeignKey
ALTER TABLE "salepartners" DROP CONSTRAINT "salepartners_created_by_admin_id_fkey";

-- DropForeignKey
ALTER TABLE "salesanalytics" DROP CONSTRAINT "salesanalytics_partner_id_fkey";

-- DropForeignKey
ALTER TABLE "salesanalytics" DROP CONSTRAINT "salesanalytics_territory_id_fkey";

-- DropForeignKey
ALTER TABLE "services" DROP CONSTRAINT "services_org_id_fkey";

-- DropForeignKey
ALTER TABLE "services" DROP CONSTRAINT "services_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_org_id_fkey";

-- DropForeignKey
ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_planVersion_id_fkey";

-- DropForeignKey
ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_plan_id_fkey";

-- DropForeignKey
ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_referredByPartner_id_fkey";

-- DropForeignKey
ALTER TABLE "supporttickets" DROP CONSTRAINT "supporttickets_created_by_partner_id_fkey";

-- DropForeignKey
ALTER TABLE "supporttickets" DROP CONSTRAINT "supporttickets_created_by_employee_id_fkey";

-- DropForeignKey
ALTER TABLE "supporttickets" DROP CONSTRAINT "supporttickets_assigned_to_admin_id_fkey";

-- DropForeignKey
ALTER TABLE "supporttickets" DROP CONSTRAINT "supporttickets_assigned_to_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_org_id_fkey";

-- DropForeignKey
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_employee_fkey";

-- DropForeignKey
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_assignedBy_fkey";

-- DropForeignKey
ALTER TABLE "territories" DROP CONSTRAINT "territories_parent_id_fkey";

-- DropForeignKey
ALTER TABLE "territories" DROP CONSTRAINT "territories_delegated_lead_id_fkey";

-- DropForeignKey
ALTER TABLE "territories" DROP CONSTRAINT "territories_assigned_partner_id_fkey";

-- DropForeignKey
ALTER TABLE "users" DROP CONSTRAINT "users_addedBy_fkey";

-- DropForeignKey
ALTER TABLE "users" DROP CONSTRAINT "users_businessOwnerId_fkey";

-- DropForeignKey
ALTER TABLE "workflows" DROP CONSTRAINT "workflows_admin_id_fkey";

-- DropForeignKey
ALTER TABLE "workflows" DROP CONSTRAINT "workflows_created_by_fkey";

-- DropForeignKey
ALTER TABLE "workflows" DROP CONSTRAINT "workflows_assigned_to_fkey";

-- DropForeignKey
ALTER TABLE "workflows" DROP CONSTRAINT "workflows_executedBy_fkey";

-- AlterTable
ALTER TABLE "accountings" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "activities" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "aidatastores" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "approvals" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "attendances" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "blocks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businesshelpfeedbacks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businessoperationassets" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businessrequestdrafts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businesssetups" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businesssupportattachments" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businesstaskdetails" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businesstaskoperations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businesstasktemplates" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businessteamfiles" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businessteamprofiles" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "businessworkflows" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "calendars" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "calls" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "chats" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "contacts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "customertimecorrections" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "customertimelocks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "customertimeoperations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "deals" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "earnings" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "folders" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "freeslots" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "inboxes" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "koraagentconversations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "koragos" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "leaves" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "leavebalances" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "mails" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "mobileappsettings" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "mobilebugreports" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "mobilefeedstates" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "notifies" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvaccessrequests" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvactions" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvapikeys" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvapprovals" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvarticles" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvassessmentattempts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvassets" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvaudiences" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvaudits" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvauthsessions" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvautomations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvautomationruns" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvavailabilityrules" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbankaccounts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbillingchanges" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbillingpolicies" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvblogposts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbookingattempts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbrandkits" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbusinessinvoices" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbusinessknowledges" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbusinesspayments" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbusinessrequests" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbusinesssupporters" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvbusinesstasks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcalendarevents" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcampaigns" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcandidates" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcases" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcertificates" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvchangedrafts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvchannelconversations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcodereviews" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcollections" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcommissionrules" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcontentgaps" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcontracts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvconversations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcourseversions" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcreditrequests" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcustomerdocs" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcustomergroups" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcustomerknowledges" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvcustomernotes" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvdeliveryrequests" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvdepartments" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvdeployments" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvdeskshifts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvdeveloperarticlefeedbacks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvdevelopercoachings" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvdeveloperhelprequests" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvdiagnosticruns" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvdomains" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvdomainevents" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvemailcampaigns" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvenvironments" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvescalations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvexpenses" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvfinanceperiods" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvfolders" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvincidents" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvintegrations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvinvestigations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvinvoices" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvjobopenings" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvknowledges" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvknowledgesources" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvleadactivities" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvleadoffers" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvlearningassignments" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvliveevents" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvlivesessions" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvmemberships" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvofficedocs" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvonboardings" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvorgactivities" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvorganizations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvoutboxes" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvpartnerportfolios" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvpayouts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvpeopleassignments" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvpeoplecoachings" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvpeoplecoverages" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvpeoplehelpfeedbacks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvpeoplerequests" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvperformancereviews" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvpersonalmemories" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvplanversions" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvportalchallenges" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvprivacyrequests" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvproducts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvproviderevents" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvpurchaseorders" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvqualityreviews" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvqueues" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvqueueitems" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvredirects" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvrefunds" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvreleases" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvreservationblocks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvroles" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsalesaccruals" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsalespreferences" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsalesrequests" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvservices" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvserviceownerships" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsettings" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsiteorders" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsitepages" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsiteproducts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsiteservices" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsocialaccounts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsocialposts" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvstocks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvstockmovements" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvstripeevents" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsuppliers" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvsupportconversations" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvtasks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvteammembers" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvteamprojects" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvtenantaccesses" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvtimecorrections" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvtimeentries" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvtimeoffs" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvtimestates" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvtraces" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvtransactions" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvtrendwatches" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvusagecounters" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvusageevents" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvusagerecords" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvwebhooks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvwebsites" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvwebsitecomments" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvwebsitemessages" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvwebsiteproposals" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvwebsitereleases" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvworkflowruns" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "nvworkflowtemplates" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ownercustomfields" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ownercustomfieldvalues" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ownerdatajobs" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ownerprivacyrequests" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ownersettings" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ownersettingsaudits" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "platformsettings" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "requests" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "salepartners" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "salesanalytics" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "services" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "subscriptionplans" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "supporttickets" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "territories" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "workflows" ADD COLUMN     "__v" INTEGER NOT NULL DEFAULT 0;

