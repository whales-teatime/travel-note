-- Only an unguessable invite can open a group. Membership keys are hashed.
CREATE TABLE IF NOT EXISTS travel_groups (
  id TEXT PRIMARY KEY,
  state_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);
