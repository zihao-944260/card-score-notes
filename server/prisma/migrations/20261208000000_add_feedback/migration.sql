CREATE TABLE `Feedback` (
    `id` VARCHAR(191) NOT NULL,
    `openId` VARCHAR(191) NOT NULL,
    `clientToken` VARCHAR(64) NOT NULL,
    `content` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `minuteBucket` INTEGER NOT NULL,
    `nextAttemptAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `notifiedAt` DATETIME(3) NULL,
    UNIQUE INDEX `Feedback_openId_clientToken_key`(`openId`, `clientToken`),
    UNIQUE INDEX `Feedback_openId_minuteBucket_key`(`openId`, `minuteBucket`),
    INDEX `Feedback_notifiedAt_nextAttemptAt_idx`(`notifiedAt`, `nextAttemptAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
