CREATE TABLE `MiniProgramConfig` (
    `id` INTEGER NOT NULL,
    `lanModeEnabled` BOOLEAN NOT NULL,
    `updatedBy` VARCHAR(32) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
