CREATE TABLE IF NOT EXISTS rooms (
  code TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  touched INTEGER NOT NULL,
  state TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS rooms_touched ON rooms(touched);
