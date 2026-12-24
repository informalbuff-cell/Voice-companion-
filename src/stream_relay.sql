-- D1-compatible candidate, not applied to deployed Site.
-- Each random turn id scopes one fresh AES-GCM key. Only ciphertext lives here.
CREATE TABLE IF NOT EXISTS stream_turns (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL UNIQUE,
 worker_id TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running')),
 wrapped_key TEXT NOT NULL,
 next_in INTEGER NOT NULL DEFAULT 0,
 next_out INTEGER NOT NULL DEFAULT 0,
 input_closed INTEGER NOT NULL DEFAULT 0 CHECK(input_closed IN (0,1)),
 output_closed INTEGER NOT NULL DEFAULT 0 CHECK(output_closed IN (0,1)),
 consumed_in INTEGER NOT NULL DEFAULT -1,
 consumed_out INTEGER NOT NULL DEFAULT -1,
 in_bytes INTEGER NOT NULL DEFAULT 0,
 out_bytes INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stream_turns_claim ON stream_turns(worker_id,status,created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stream_turns_expiry ON stream_turns(expires_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stream_frames (
 turn_id TEXT NOT NULL REFERENCES stream_turns(id) ON DELETE CASCADE,
 direction TEXT NOT NULL CHECK(direction IN ('in','out')),
 seq INTEGER NOT NULL CHECK(seq>=0 AND seq<=64),
 final INTEGER NOT NULL CHECK(final IN (0,1)),
 iv TEXT NOT NULL CHECK(length(iv)=16),
 ciphertext TEXT NOT NULL CHECK(length(ciphertext) BETWEEN 24 AND 1500000),
 PRIMARY KEY(turn_id,direction,seq)
);
--> statement-breakpoint
-- SQL trigger checks must be atomic with insert, including concurrent requests.
CREATE TRIGGER IF NOT EXISTS stream_frame_guard BEFORE INSERT ON stream_frames
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM stream_turns t WHERE t.id=NEW.turn_id AND
  ((NEW.direction='in' AND t.input_closed=0 AND NEW.seq=t.next_in AND NEW.seq<=40
    AND (NEW.seq<40 OR NEW.final=1) AND length(NEW.ciphertext)<=60000
    AND t.in_bytes+length(NEW.ciphertext)<=2000000
    AND t.next_in-t.consumed_in<=9)
    OR
   (NEW.direction='out' AND t.status='running' AND t.output_closed=0 AND NEW.seq=t.next_out AND NEW.seq<=64
    AND (NEW.seq<64 OR NEW.final=1)
    AND t.out_bytes+length(NEW.ciphertext)<=4000000
    AND t.next_out-t.consumed_out<=9)))
  THEN RAISE(ABORT,'stream sequence, terminal or budget violation') END;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS stream_frame_advance AFTER INSERT ON stream_frames
BEGIN
 UPDATE stream_turns SET
  next_in=next_in+CASE WHEN NEW.direction='in' THEN 1 ELSE 0 END,
  next_out=next_out+CASE WHEN NEW.direction='out' THEN 1 ELSE 0 END,
  input_closed=CASE WHEN NEW.direction='in' THEN NEW.final ELSE input_closed END,
  output_closed=CASE WHEN NEW.direction='out' THEN NEW.final ELSE output_closed END,
  in_bytes=in_bytes+CASE WHEN NEW.direction='in' THEN length(NEW.ciphertext) ELSE 0 END,
  out_bytes=out_bytes+CASE WHEN NEW.direction='out' THEN length(NEW.ciphertext) ELSE 0 END
 WHERE id=NEW.turn_id;
END;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stream_workers (
 slot INTEGER PRIMARY KEY CHECK(slot=1), worker_id TEXT NOT NULL,
 public_key TEXT NOT NULL, seen_at INTEGER NOT NULL
);
