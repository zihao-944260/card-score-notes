ALTER TABLE `CardRoom`
  ADD COLUMN `potEnabled` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `potStakeCent` INTEGER NOT NULL DEFAULT 1;

CREATE TABLE `CardPotHand` (
  `id` VARCHAR(191) NOT NULL,
  `roomId` VARCHAR(191) NOT NULL,
  `roomRound` INTEGER NOT NULL,
  `handNo` INTEGER NOT NULL,
  `stakeCent` INTEGER NOT NULL,
  `totalCent` INTEGER NOT NULL,
  `participants` JSON NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'open',
  `winnerOpenId` VARCHAR(191) NULL,
  `claimantOpenId` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `claimedAt` DATETIME(3) NULL,
  INDEX `CardPotHand_roomId_roomRound_status_idx` (`roomId`, `roomRound`, `status`),
  UNIQUE INDEX `CardPotHand_roomId_roomRound_handNo_key` (`roomId`, `roomRound`, `handNo`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CardPotHand_roomId_fkey` FOREIGN KEY (`roomId`) REFERENCES `CardRoom` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `CardClaim` ADD COLUMN `potHandId` VARCHAR(191) NULL;
