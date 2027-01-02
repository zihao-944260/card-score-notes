CREATE TABLE `GameNote` (
    `settlementId` VARCHAR(191) NOT NULL,
    `openId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `content` TEXT NOT NULL,
    PRIMARY KEY (`openId`, `settlementId`),
    INDEX `GameNote_settlementId_idx` (`settlementId`),
    CONSTRAINT `GameNote_settlementId_fkey` FOREIGN KEY (`settlementId`)
        REFERENCES `CardSettlement`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
