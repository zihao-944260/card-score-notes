ALTER TABLE `Feedback`
  ADD COLUMN `status` VARCHAR(16) NOT NULL DEFAULT 'new',
  ADD COLUMN `adminNote` TEXT NULL,
  ADD COLUMN `handledAt` DATETIME(3) NULL,
  ADD COLUMN `handledBy` VARCHAR(64) NULL,
  ADD INDEX `Feedback_status_createdAt_idx` (`status`, `createdAt`);
