-- Prepared additive schema only; no production execution authorised.
CREATE TABLE notification_retention_holds (
 id text PRIMARY KEY NOT NULL,
 workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 outbox_id text NOT NULL REFERENCES invoice_outbox(id) ON DELETE CASCADE,
 reason text NOT NULL,
 authorised_by text NOT NULL,
 created_at text NOT NULL,
 review_due text NOT NULL,
 status text NOT NULL DEFAULT 'active',
 released_at text,
 released_by text
);
CREATE INDEX notification_retention_hold_scope ON notification_retention_holds(workspace_id,outbox_id,status);
