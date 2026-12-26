CREATE TABLE `VoiceWallet` (
  `openId` VARCHAR(191) NOT NULL,
  `remaining` INTEGER NOT NULL DEFAULT 3,
  PRIMARY KEY (`openId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `CardMember` ADD COLUMN `personalVoice` BOOLEAN NULL;
-- 已开启的测试房间不自动消费新卡。
UPDATE `CardRoom` SET `roomVoice` = false, `stateVersion` = `stateVersion` + 1 WHERE `roomVoice` = true AND `status` = 'active';
