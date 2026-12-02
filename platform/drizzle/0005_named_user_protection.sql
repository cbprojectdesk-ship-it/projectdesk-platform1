ALTER TABLE subscription_accounts ADD COLUMN named_user_terms_version TEXT;
--> statement-breakpoint
ALTER TABLE subscription_accounts ADD COLUMN named_user_terms_accepted_at TEXT;
--> statement-breakpoint
ALTER TABLE subscription_accounts ADD COLUMN named_user_terms_accepted_by TEXT;
--> statement-breakpoint
-- One authentication identity may hold one staff seat. If historical data
-- already contains duplicates this index refuses the migration rather than
-- deleting or reassigning access; an owner-reviewed repair is required first.
CREATE UNIQUE INDEX memberships_unique_staff_seat
  ON memberships(workspace_id, staff_id)
  WHERE role = 'staff' AND staff_id IS NOT NULL;
--> statement-breakpoint
CREATE TABLE account_clients (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  staff_id TEXT,
  client_hash TEXT NOT NULL,
  network_hash TEXT NOT NULL,
  device_label TEXT NOT NULL,
  region TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 1 CHECK(request_count >= 1),
  PRIMARY KEY(workspace_id, user_id, client_hash)
);
--> statement-breakpoint
CREATE INDEX account_clients_recent ON account_clients(workspace_id, last_seen);
--> statement-breakpoint
CREATE TABLE security_signals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  staff_id TEXT,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('low','medium','high')),
  summary TEXT NOT NULL,
  client_hash TEXT NOT NULL,
  network_hash TEXT NOT NULL,
  region TEXT,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX security_signals_recent ON security_signals(workspace_id, created_at);
--> statement-breakpoint
CREATE TABLE security_cases (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  subject_user_id TEXT NOT NULL,
  subject_staff_id TEXT,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('low','medium','high')),
  status TEXT NOT NULL CHECK(status IN ('open','verification_requested','warned','review','resolved','dismissed')),
  summary TEXT NOT NULL,
  evidence TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  reviewed_by TEXT,
  resolution TEXT,
  resolved_at TEXT
);
--> statement-breakpoint
CREATE INDEX security_cases_open ON security_cases(workspace_id, status, updated_at);
--> statement-breakpoint
CREATE TABLE security_case_actions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES security_cases(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX security_case_actions_case ON security_case_actions(case_id, created_at);
--> statement-breakpoint
CREATE TABLE seat_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  staff_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('activated','deactivated','invited','accepted','revoked')),
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX seat_events_recent ON seat_events(workspace_id, created_at);
--> statement-breakpoint
CREATE TABLE account_restrictions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('active','lifted')),
  reason TEXT NOT NULL,
  case_id TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  lifted_by TEXT,
  lifted_at TEXT,
  appeal TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX account_restrictions_active
  ON account_restrictions(workspace_id, user_id)
  WHERE status = 'active';
