CREATE TABLE `VoiceCardUsage` (
  `openId` VARCHAR(191) NOT NULL,
  `roomId` VARCHAR(191) NOT NULL,
  `code` VARCHAR(4) NOT NULL,
  `title` VARCHAR(20) NOT NULL,
  `scope` VARCHAR(16) NULL,
  `usedAt` DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`openId`, `roomId`),
  INDEX `VoiceCardUsage_openId_usedAt_idx` (`openId`, `usedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 旧版只保存了房间解锁状态，关闭后仍为 false，无法推断首次开启时间与模式。
INSERT INTO VoiceCardUsage (openId, roomId, code, title, scope, usedAt)
SELECT m.openId, m.roomId, r.code, r.title, NULL, NULL
FROM CardMember m JOIN CardRoom r ON r.id = m.roomId
WHERE m.personalVoice IS NOT NULL;
