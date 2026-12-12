ALTER TABLE travel_groups ADD COLUMN public_id TEXT;
ALTER TABLE travel_groups ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE travel_groups ADD COLUMN locked INTEGER NOT NULL DEFAULT 1 CHECK (locked IN (0, 1));

-- Older links remain valid invites. A separate public ID keeps them private.
UPDATE travel_groups SET public_id=lower(hex(randomblob(18))), name=json_extract(state_json, '$.name');
CREATE UNIQUE INDEX IF NOT EXISTS travel_groups_public_id ON travel_groups(public_id);
