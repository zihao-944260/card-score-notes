CREATE TABLE `FeedbackImageReceipt` (
    `tokenHash` CHAR(64) NOT NULL,
    `openId` VARCHAR(191) NOT NULL,
    `images` JSON NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    INDEX `FeedbackImageReceipt_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`tokenHash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
