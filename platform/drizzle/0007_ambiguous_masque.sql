-- Prepared additive schema only; no production execution authorised.
CREATE TABLE billing_requests (
 id text PRIMARY KEY NOT NULL,
 workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 kind text NOT NULL,
 status text NOT NULL,
 requested_by text NOT NULL,
 requested_at text NOT NULL,
 details text NOT NULL,
 eligibility text,
 provider_reference text,
 decision text,
 decided_by text,
 decided_at text,
 outcome text,
 created_at text NOT NULL,
 updated_at text NOT NULL
);
CREATE INDEX billing_requests_workspace ON billing_requests(workspace_id,status,requested_at);
CREATE INDEX billing_requests_provider ON billing_requests(provider_reference);
