-- CreateTable
CREATE TABLE `CardRoom` (
    `id` VARCHAR(191) NOT NULL,
    `code` VARCHAR(4) NOT NULL,
    `ownerOpenId` VARCHAR(191) NOT NULL,
    `title` VARCHAR(20) NOT NULL DEFAULT '',
    `unitCent` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(16) NOT NULL DEFAULT 'active',
    `round` INTEGER NOT NULL DEFAULT 1,
    `memberLimit` INTEGER NOT NULL DEFAULT 12,
    `version` INTEGER NOT NULL DEFAULT 0,
    `stateVersion` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `archivedAt` DATETIME(3) NULL,

    UNIQUE INDEX `CardRoom_code_key`(`code`),
    INDEX `CardRoom_ownerOpenId_status_idx`(`ownerOpenId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CardMember` (
    `roomId` VARCHAR(191) NOT NULL,
    `openId` VARCHAR(191) NOT NULL,
    `nickName` VARCHAR(30) NOT NULL DEFAULT '',
    `avatarUrl` VARCHAR(512) NULL,
    `role` VARCHAR(16) NOT NULL DEFAULT 'member',
    `seatNo` INTEGER NOT NULL DEFAULT 0,
    `joinedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `leftAt` DATETIME(3) NULL,
    `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CardMember_openId_idx`(`openId`),
    PRIMARY KEY (`roomId`, `openId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CardClaim` (
    `id` VARCHAR(191) NOT NULL,
    `roomId` VARCHAR(191) NOT NULL,
    `round` INTEGER NOT NULL,
    `seq` INTEGER NOT NULL DEFAULT 0,
    `type` VARCHAR(16) NOT NULL DEFAULT 'pay',
    `fromOpenId` VARCHAR(191) NOT NULL,
    `toOpenId` VARCHAR(191) NOT NULL,
    `amountCent` INTEGER NOT NULL,
    `creatorOpenId` VARCHAR(191) NOT NULL,
    `clientToken` VARCHAR(191) NOT NULL,
    `reversalOf` VARCHAR(191) NULL,
    `note` VARCHAR(30) NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'active',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CardClaim_roomId_round_seq_idx`(`roomId`, `round`, `seq`),
    UNIQUE INDEX `CardClaim_roomId_creatorOpenId_clientToken_key`(`roomId`, `creatorOpenId`, `clientToken`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CardSettlement` (
    `id` VARCHAR(191) NOT NULL,
    `roomId` VARCHAR(191) NOT NULL,
    `round` INTEGER NOT NULL,
    `creatorOpenId` VARCHAR(191) NOT NULL,
    `balances` JSON NOT NULL,
    `plan` JSON NOT NULL,
    `matrix` JSON NOT NULL,
    `claimCount` INTEGER NOT NULL DEFAULT 0,
    `paidMarks` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CardSettlement_roomId_idx`(`roomId`),
    UNIQUE INDEX `CardSettlement_roomId_round_key`(`roomId`, `round`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `CardMember` ADD CONSTRAINT `CardMember_roomId_fkey` FOREIGN KEY (`roomId`) REFERENCES `CardRoom`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CardClaim` ADD CONSTRAINT `CardClaim_roomId_fkey` FOREIGN KEY (`roomId`) REFERENCES `CardRoom`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CardSettlement` ADD CONSTRAINT `CardSettlement_roomId_fkey` FOREIGN KEY (`roomId`) REFERENCES `CardRoom`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

