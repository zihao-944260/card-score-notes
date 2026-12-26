CREATE TABLE `VoiceMetric` (
  `id` VARCHAR(191) NOT NULL,
  `day` CHAR(10) NOT NULL,
  `kind` VARCHAR(16) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `VoiceMetric_day_kind_idx` (`day`, `kind`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO VoiceMetric (id, day, kind)
VALUES ('start', DATE_FORMAT(UTC_TIMESTAMP() + INTERVAL 8 HOUR, '%Y-%m-%d'), 'start');
