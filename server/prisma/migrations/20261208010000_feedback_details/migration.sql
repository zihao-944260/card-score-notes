ALTER TABLE `Feedback` ADD COLUMN `title` VARCHAR(80) NULL,
                       ADD COLUMN `category` VARCHAR(16) NULL;

CREATE TABLE `FeedbackImage` (
    `feedbackId` VARCHAR(191) NOT NULL,
    `position` INTEGER NOT NULL,
    `format` VARCHAR(8) NOT NULL,
    `data` MEDIUMBLOB NOT NULL,
    PRIMARY KEY (`feedbackId`, `position`),
    CONSTRAINT `FeedbackImage_feedbackId_fkey` FOREIGN KEY (`feedbackId`)
      REFERENCES `Feedback`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
