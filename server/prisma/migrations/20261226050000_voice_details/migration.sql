ALTER TABLE VoiceMetric
  ADD COLUMN content VARCHAR(256) NULL,
  ADD COLUMN recordedAt DATETIME(3) NULL,
  ADD COLUMN roomCode VARCHAR(4) NULL,
  ADD INDEX VoiceMetric_day_recordedAt_idx (day, recordedAt);
