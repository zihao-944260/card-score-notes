CREATE TABLE `VoiceCardGrant` (
  `requestId` CHAR(32) NOT NULL,
  `openId` VARCHAR(191) NOT NULL,
  `adminId` VARCHAR(191) NOT NULL,
  `operator` VARCHAR(32) NOT NULL,
  `quantity` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`requestId`),
  INDEX `VoiceCardGrant_openId_createdAt_idx` (`openId`, `createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
