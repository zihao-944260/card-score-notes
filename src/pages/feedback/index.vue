<script setup lang="ts">
import { computed, ref } from 'vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseButton from '@/components/base/BaseButton/index.vue'
import { post } from '@/api/request'
import { ensureRoomMode } from '@/utils/roomMode'
import { ensureAuth } from '@/composables/useAuth'
import { useSafeInset } from '@/composables/useSafeInset'
import { useThemeVars } from '@/composables/useThemeVars'
import { genClientToken } from '@/utils/clientToken'

const { topInset, bottomInset } = useSafeInset()
const { vars } = useThemeVars()
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const categories = ['展示问题', '逻辑问题', '建议', '其他']
const title = ref('')
const category = ref('')
const content = ref('')
const photos = ref<string[]>([])
const picking = ref(false)
const sending = ref(false)
const submitted = ref(false)
const error = ref('')
const canSubmit = computed(
  () => !!title.value.trim() && !!content.value.trim() && !sending.value && !picking.value,
)
let uploaded: { paths: string; token: string; expires: number } | undefined
let lastDraft = ''
let clientToken = ''

function choosePhotos() {
  if (sending.value || picking.value || photos.value.length >= 3) return
  picking.value = true
  wx.chooseMedia({
    mediaType: ['image'],
    count: 3 - photos.value.length,
    sizeType: ['original'],
    success({ tempFiles }) {
      const valid = tempFiles.filter((file) => file.size <= 2 * 1024 * 1024)
      photos.value.push(...valid.map((file) => file.tempFilePath).slice(0, 3 - photos.value.length))
      error.value = valid.length < tempFiles.length ? '超过 2 MB 的图片未添加，请缩小后重选。' : ''
    },
    fail(err) {
      if (!err.errMsg.includes('cancel')) error.value = '无法选择图片，请重试'
    },
    complete() {
      picking.value = false
    },
  })
}

function preview(path: string) {
  uni.previewImage({ current: path, urls: photos.value })
}
function remove(index: number) {
  if (!sending.value) photos.value.splice(index, 1)
}
function readPhoto(filePath: string): Promise<string> {
  return new Promise((resolve, reject) =>
    wx.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success: (res) => resolve(String(res.data)),
      fail: () => reject(new Error('图片读取失败，请移除后重新选择')),
    }),
  )
}

async function submit() {
  if (!canSubmit.value || submitted.value) return
  sending.value = true
  error.value = ''
  const fields = {
    title: title.value.trim(),
    category: category.value || null,
    content: content.value.trim(),
  }
  const draft = JSON.stringify([fields, photos.value])
  if (lastDraft !== draft) {
    clientToken = genClientToken()
    lastDraft = draft
  }
  try {
    if ((await ensureRoomMode()) === 'lan') throw new Error('局域网模式暂不支持提交反馈')
    if (!(await ensureAuth())) throw new Error('请先登录后重试')
    let imageToken: string | undefined
    if (photos.value.length) {
      const paths = JSON.stringify(photos.value)
      if (uploaded?.paths === paths && uploaded.expires > Date.now()) {
        imageToken = uploaded.token
      } else {
        const images = await Promise.all(photos.value.map(readPhoto))
        const result = await post<{ imageToken: string }>(
          '/feedback/images',
          { images },
          { timeout: 60000 },
        )
        if (!result?.imageToken) throw new Error('图片上传失败，请稍后重试')
        imageToken = result.imageToken
        uploaded = { paths, token: imageToken, expires: Date.now() + 14 * 60000 }
      }
    }
    await post('/feedback', { ...fields, imageToken, clientToken }, { timeout: 60000 })
    submitted.value = true
  } catch (err) {
    if (err instanceof Error && err.message.includes('图片凭证')) uploaded = undefined
    error.value = err instanceof Error ? err.message : '提交失败，请稍后重试'
  } finally {
    sending.value = false
  }
}

function goBack() {
  uni.navigateBack()
}
</script>

<template>
  <view class="feedback-page" :style="rootStyle">
    <BaseNavbar title="意见反馈" show-back />
    <scroll-view class="scroll" scroll-y :show-scrollbar="false">
      <view class="body" :style="{ paddingBottom: 'calc(32rpx + ' + bottomInset + ')' }">
        <view v-if="submitted" class="card">
          <text class="heading">反馈已收到</text>
          <text class="thanks">感谢你帮助我们改进打牌记账。</text>
          <BaseButton @tap="goBack">返回</BaseButton>
        </view>
        <template v-else>
          <view class="card">
            <text class="heading">标题</text>
            <input
              v-model="title"
              class="title-input"
              placeholder="用一句话描述问题或建议"
              :maxlength="80"
              :disabled="sending"
            />
            <text class="heading divided">反馈类型</text>
            <view class="chips">
              <view
                v-for="item in categories"
                :key="item"
                :class="['chip', { selected: item === category }]"
                @tap="!sending && (category = category === item ? '' : item)"
                >{{ item }}</view
              >
            </view>
          </view>
          <view class="card">
            <text class="heading">正文</text>
            <textarea
              v-model="content"
              class="input"
              placeholder="描述具体情况，或说说你希望如何改进…"
              :maxlength="1000"
              :disabled="sending"
            />
            <text class="count">{{ content.length }} / 1000</text>
          </view>
          <view class="card">
            <view class="row"
              ><text class="heading">上传图片</text
              ><text class="hint">{{ photos.length }} / 3</text></view
            >
            <text class="hint"
              >选填，最多 3 张，每张不超过 2
              MB。提交后图片将在第三方图床（img.scdn.io）公开，任何人都可通过链接查看。请先遮挡敏感信息。</text
            >
            <view class="photos">
              <view v-for="(path, i) in photos" :key="path" class="tile">
                <image class="thumb" :src="path" mode="aspectFill" @tap="preview(path)" />
                <view v-if="!sending" class="remove" aria-label="移除图片" @tap.stop="remove(i)"
                  >×</view
                >
              </view>
              <view
                v-if="photos.length < 3"
                class="add tile"
                aria-label="添加图片"
                @tap="choosePhotos"
                >＋</view
              >
            </view>
          </view>
          <text v-if="error" class="error">{{ error }}</text>
          <BaseButton :disabled="!canSubmit" @tap="submit">{{
            sending ? '提交中…' : '提交反馈'
          }}</BaseButton>
        </template>
      </view>
    </scroll-view>
  </view>
</template>

<style scoped lang="scss">
.feedback-page {
  height: 100vh;
  box-sizing: border-box;
  background-color: $color-bg-page;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.scroll {
  flex: 1;
  height: 0;
  min-height: 0;
}
.body {
  padding: $space-4;
}
.card {
  padding: $space-4;
  margin-bottom: $space-3;
  background-color: $color-bg-card;
  border-radius: 28rpx;
  box-shadow: $shadow-card;
}
.heading {
  display: block;
  font-size: 30rpx;
  font-weight: 700;
  color: $color-text-1;
}
.title-input,
.input {
  box-sizing: border-box;
  width: 100%;
  margin-top: $space-2;
  font-size: 28rpx;
}
.title-input {
  height: 64rpx;
}
.divided {
  border-top: 1rpx solid $color-border;
  margin-top: $space-2;
  padding-top: $space-3;
}
.chips,
.photos {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-top: $space-2;
}
.chip {
  padding: 12rpx 20rpx;
  border-radius: 40rpx;
  color: $color-text-2;
  background-color: $color-fill;
  font-size: 24rpx;
}
.selected {
  color: $color-primary;
  background-color: $color-primary-light;
  font-weight: 600;
}
.input {
  height: 174rpx;
}
.count,
.hint {
  display: block;
  color: $color-text-3;
  font-size: 24rpx;
}
.count {
  text-align: right;
}
.row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: $space-1;
}
.tile {
  position: relative;
  width: 144rpx;
  height: 144rpx;
}
.thumb,
.add {
  border-radius: 18rpx;
}
.thumb {
  width: 100%;
  height: 100%;
}
.add {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 2rpx dashed $color-border;
  color: $color-primary;
  background-color: $color-fill-light;
  font-size: 48rpx;
}
.remove {
  position: absolute;
  right: 0;
  top: 0;
  width: 44rpx;
  height: 44rpx;
  line-height: 44rpx;
  text-align: center;
  border-radius: 50%;
  color: white;
  background-color: rgba(26, 29, 36, 0.72);
}
.thanks,
.error {
  display: block;
  margin-bottom: $space-3;
  font-size: 28rpx;
}
.thanks {
  margin-top: $space-2;
  color: $color-text-2;
}
.error {
  color: $color-danger;
}
</style>
