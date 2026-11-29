ALTER TABLE telegram_bots
  ADD COLUMN polling_offset bigint NOT NULL DEFAULT 0;
