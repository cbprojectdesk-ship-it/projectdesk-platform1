import { sqliteTable, text, integer, primaryKey, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
export const workspaces = sqliteTable('workspaces', {
 id:text('id').primaryKey(), name:text('name').notNull(), revision:integer('revision').notNull().default(0),
 document:text('document').notNull(), lastOperation:text('last_operation'), createdAt:text('created_at').notNull(), updatedAt:text('updated_at').notNull()
});
export const memberships=sqliteTable('memberships',{
 workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 userId:text('user_id').notNull(),role:text('role').notNull(),staffId:text('staff_id'),
},t=>[primaryKey({columns:[t.workspaceId,t.userId]}),index('memberships_user').on(t.userId)]);
export const history=sqliteTable('history',{
 workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 revision:integer('revision').notNull(),document:text('document').notNull(),createdAt:text('created_at').notNull()
},t=>[primaryKey({columns:[t.workspaceId,t.revision]})]);
export const operations=sqliteTable('operations',{
 workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 id:text('id').notNull(),userId:text('user_id').notNull(),response:text('response').notNull(),createdAt:text('created_at').notNull()
},t=>[primaryKey({columns:[t.workspaceId,t.id]})]);
export const events=sqliteTable('events',{
 workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 id:text('id').notNull(),userId:text('user_id').notNull(),action:text('action').notNull(),createdAt:text('created_at').notNull()
},t=>[primaryKey({columns:[t.workspaceId,t.id]})]);
export const commandAttempts=sqliteTable('command_attempts',{
 workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 userId:text('user_id').notNull(),windowStart:text('window_start').notNull(),count:integer('count').notNull().default(0),
},t=>[primaryKey({columns:[t.workspaceId,t.userId,t.windowStart]}),index('command_attempts_window').on(t.windowStart)]);

export const invitations=sqliteTable('invitations',{
 hash:text('hash').primaryKey(),workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 email:text('email').notNull(),staffId:text('staff_id').notNull(),expiresAt:text('expires_at').notNull(),acceptedBy:text('accepted_by'),createdAt:text('created_at').notNull()
});

// Survive workspace deletion to retain trial and external billing identity.
export const subscriptionAccounts=sqliteTable('subscription_accounts',{
 workspaceId:text('workspace_id').primaryKey(),trialEnd:text('trial_end').notNull(),
 customerId:text('customer_id').unique(),checkoutId:text('checkout_id'),
 checkoutGeneration:integer('checkout_generation').notNull().default(0),
 termsVersion:text('terms_version'),termsAcceptedAt:text('terms_accepted_at'),
namedUserTermsVersion:text('named_user_terms_version'),namedUserTermsAcceptedAt:text('named_user_terms_accepted_at'),namedUserTermsAcceptedBy:text('named_user_terms_accepted_by')
});
export const subscriptionEvents=sqliteTable('subscription_events',{
 id:text('id').primaryKey(),workspaceId:text('workspace_id').notNull(),
 type:text('type').notNull(),receivedAt:text('received_at').notNull()
});

// Immutable provider payload is private server state; never include it in staff views.
export const invoiceOutbox=sqliteTable('invoice_outbox',{
 id:text('id').primaryKey(),workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 invoiceId:text('invoice_id').notNull(),mode:text('mode').notNull(),payload:text('payload').notNull(),status:text('status').notNull(),
 attempts:integer('attempts').notNull().default(0),providerId:text('provider_id').unique(),firstAttemptAt:text('first_attempt_at'),nextAttemptAt:text('next_attempt_at').notNull(),
 leaseToken:text('lease_token'),leaseUntil:text('lease_until'),lastError:text('last_error'),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull()
},t=>[uniqueIndex('invoice_outbox_invoice').on(t.workspaceId,t.invoiceId),index('invoice_outbox_pending').on(t.mode,t.status,t.nextAttemptAt)]);
export const invoiceEmailEvents=sqliteTable('invoice_email_events',{
 id:text('id').primaryKey(),workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 outboxId:text('outbox_id').notNull().references(()=>invoiceOutbox.id,{onDelete:'cascade'}),status:text('status').notNull(),createdAt:text('created_at').notNull()
});

export const accountClients=sqliteTable('account_clients',{
 workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),userId:text('user_id').notNull(),staffId:text('staff_id'),clientHash:text('client_hash').notNull(),networkHash:text('network_hash').notNull(),deviceLabel:text('device_label').notNull(),region:text('region'),firstSeen:text('first_seen').notNull(),lastSeen:text('last_seen').notNull(),requestCount:integer('request_count').notNull().default(1)
},t=>[primaryKey({columns:[t.workspaceId,t.userId,t.clientHash]}),index('account_clients_recent').on(t.workspaceId,t.lastSeen)]);
export const securitySignals=sqliteTable('security_signals',{
 id:text('id').primaryKey(),workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),userId:text('user_id').notNull(),staffId:text('staff_id'),kind:text('kind').notNull(),severity:text('severity').notNull(),summary:text('summary').notNull(),clientHash:text('client_hash').notNull(),networkHash:text('network_hash').notNull(),region:text('region'),createdAt:text('created_at').notNull()
},t=>[index('security_signals_recent').on(t.workspaceId,t.createdAt)]);
export const securityCases=sqliteTable('security_cases',{
 id:text('id').primaryKey(),workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),subjectUserId:text('subject_user_id').notNull(),subjectStaffId:text('subject_staff_id'),kind:text('kind').notNull(),severity:text('severity').notNull(),status:text('status').notNull(),summary:text('summary').notNull(),evidence:text('evidence').notNull(),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),reviewedBy:text('reviewed_by'),resolution:text('resolution'),resolvedAt:text('resolved_at')
},t=>[index('security_cases_open').on(t.workspaceId,t.status,t.updatedAt)]);
export const securityCaseActions=sqliteTable('security_case_actions',{
 id:text('id').primaryKey(),caseId:text('case_id').notNull().references(()=>securityCases.id,{onDelete:'cascade'}),workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),actorUserId:text('actor_user_id').notNull(),action:text('action').notNull(),note:text('note').notNull(),createdAt:text('created_at').notNull()
},t=>[index('security_case_actions_case').on(t.caseId,t.createdAt)]);
export const seatEvents=sqliteTable('seat_events',{
 id:text('id').primaryKey(),workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),staffId:text('staff_id').notNull(),userId:text('user_id').notNull(),action:text('action').notNull(),createdAt:text('created_at').notNull()
},t=>[index('seat_events_recent').on(t.workspaceId,t.createdAt)]);
export const accountRestrictions=sqliteTable('account_restrictions',{
 id:text('id').primaryKey(),workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),userId:text('user_id').notNull(),status:text('status').notNull(),reason:text('reason').notNull(),caseId:text('case_id'),createdBy:text('created_by').notNull(),createdAt:text('created_at').notNull(),liftedBy:text('lifted_by'),liftedAt:text('lifted_at'),appeal:text('appeal')
});


export const notificationRetentionHolds=sqliteTable('notification_retention_holds',{
 id:text('id').primaryKey(),workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 outboxId:text('outbox_id').notNull().references(()=>invoiceOutbox.id,{onDelete:'cascade'}),
 reason:text('reason').notNull(),authorisedBy:text('authorised_by').notNull(),createdAt:text('created_at').notNull(),
 reviewDue:text('review_due').notNull(),status:text('status').notNull().default('active'),releasedAt:text('released_at'),releasedBy:text('released_by')
},t=>[index('notification_retention_hold_scope').on(t.workspaceId,t.outboxId,t.status)]);

// Refund, dispute and package-change requests are records only. No money moves
// from this table; provider actions require a separate authorised procedure.
export const billingRequests=sqliteTable('billing_requests',{
 id:text('id').primaryKey(),workspaceId:text('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 kind:text('kind').notNull(),status:text('status').notNull(),requestedBy:text('requested_by').notNull(),requestedAt:text('requested_at').notNull(),
 details:text('details').notNull(),eligibility:text('eligibility'),providerReference:text('provider_reference'),
 decision:text('decision'),decidedBy:text('decided_by'),decidedAt:text('decided_at'),outcome:text('outcome'),
 createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull()
},t=>[index('billing_requests_workspace').on(t.workspaceId,t.status,t.requestedAt),index('billing_requests_provider').on(t.providerReference)]);
