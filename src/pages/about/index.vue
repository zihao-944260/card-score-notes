<script setup lang="ts">
/**
 * 关于打牌记账：使用说明与免责协议
 */
import { computed } from 'vue'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)

function openTimeline(): void {
  uni.navigateTo({ url: '/pages/timeline/index' })
}
</script>

<template>
  <view class="about-page" :style="rootStyle">
    <BaseNavbar title="关于打牌记账" show-back />
    <scroll-view class="about-scroll" scroll-y :show-scrollbar="false">
      <view class="about-content">
        <view class="about-hero card" @tap="openTimeline">
          <view class="about-logo">
            <BaseIcon name="spade" />
          </view>
          <view class="about-hero-copy">
            <text class="about-title">打牌记账</text>
            <text class="about-subtitle">简单记录每一笔，轻松核对每一局</text>
          </view>
          <view class="about-version-area">
            <!-- <text class="about-version">v1.1.2</text> -->
            <BaseIcon class="about-version-chevron" name="chevron-right" tone="muted" />
          </view>
        </view>

        <view class="about-section card">
          <text class="about-section-title">怎么使用</text>
          <view class="about-step">
            <text class="about-step-no">1</text>
            <view class="about-step-copy"
              ><text class="about-step-title">创建或加入房间</text
              ><text class="about-step-desc"
                >在首页创建房间，或输入房间号加入已有房间。也可以通过扫码快速进入。</text
              ></view
            >
          </view>
          <view class="about-step">
            <text class="about-step-no">2</text>
            <view class="about-step-copy"
              ><text class="about-step-title">添加一笔积分</text
              ><text class="about-step-desc"
                >在房间内选择“转积分”，选定付款方、收款方和金额后确认提交。</text
              ></view
            >
          </view>
          <view class="about-step">
            <text class="about-step-no">3</text>
            <view class="about-step-copy"
              ><text class="about-step-title">实时核对账目</text
              ><text class="about-step-desc"
                >房间内会同步成员、积分余额和流水。发现误记时，可在允许撤回的时间内撤回。</text
              ></view
            >
          </view>
          <view class="about-step">
            <text class="about-step-no">4</text>
            <view class="about-step-copy"
              ><text class="about-step-title">结束本局并结算</text
              ><text class="about-step-desc"
                >确认不再记账后点击“结算本局”，查看每位成员的净额和建议转账方案。</text
              ></view
            >
          </view>
        </view>

        <view class="about-section card">
          <text class="about-section-title">使用小提示</text>
          <view class="about-bullet"
            ><text class="about-bullet-dot">·</text
            ><text>积分金额以房间内显示的数字为准，提交前请先确认双方和金额。</text>
          </view>
          <view class="about-bullet"
            ><text class="about-bullet-dot">·</text
            ><text>结算后房间进入归档状态，建议所有成员在结算前完成核对。</text>
          </view>
          <view class="about-bullet"
            ><text class="about-bullet-dot">·</text
            ><text>网络异常时请稍等片刻，避免重复提交；以最终流水记录为准。</text>
          </view>
          <view class="about-bullet"
            ><text class="about-bullet-dot">·</text
            ><text>房间设置中的提醒仅影响当前设备，不代表其他成员的设置。</text>
          </view>
        </view>

        <view class="about-section card">
          <text class="about-section-title">免责协议</text>
          <text class="about-paragraph"
            >1.
            本程序是用于朋友之间记录牌局积分的工具，不参与牌局、不代收代付，也不构成任何赌博、借贷或资金结算服务。</text
          >
          <text class="about-paragraph"
            >2.
            房间成员应自行确认牌局规则、积分换算方式、流水内容和最终结算结果。因输入错误、误操作、设备故障或成员之间约定不一致产生的争议，由相关成员自行协商解决。</text
          >
          <text class="about-paragraph"
            >3.
            程序会尽力提供稳定服务，但不保证网络、服务器、微信运行环境或第三方服务始终可用。因网络中断、系统维护、不可抗力等导致的数据延迟、丢失或展示异常，程序不承担由此产生的间接损失。</text
          >
          <text class="about-paragraph"
            >4.
            结算页展示的是基于已记录流水计算出的建议结果，仅供核对参考。任何线下转账、现金交付或其他实际履约行为，均由相关成员自行确认并承担责任。</text
          >
          <text class="about-paragraph"
            >5.
            请勿在房间中发布身份证号、银行卡号、支付密码等敏感信息。使用本程序即表示你已阅读并理解以上说明。</text
          >
        </view>

        <text class="about-footer">有问题或发现异常，可通过“意见反馈”告诉我们</text>
        <view class="about-bottom-space" />
      </view>
    </scroll-view>
  </view>
</template>

<style lang="scss" scoped>
.about-page {
  height: 100vh;
  min-height: 100vh;
  background-color: $color-bg-page;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  overflow: hidden;
}

.about-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
}

.about-content {
  padding: $page-gutter;
}

.card {
  @include card;
}

.about-hero {
  display: flex;
  align-items: center;
  gap: $space-3;
  padding: $card-padding;
  margin-bottom: $card-gap;
}

.about-logo {
  width: 88rpx;
  height: 88rpx;
  border-radius: 26rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background: $color-primary-light;
  color: $color-primary;
  font-size: $font-hero;
}

.about-hero-copy {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.about-title {
  color: $color-text-1;
  font-size: $font-section;
  font-weight: $font-weight-bold;
}

.about-subtitle,
.about-version,
.about-step-desc,
.about-footer {
  color: $color-text-3;
  font-size: $font-caption;
  line-height: 1.6;
}

.about-version-area {
  display: flex;
  align-items: center;
  gap: $space-half;
}

.about-version-chevron {
  width: 28rpx;
  height: 28rpx;
}

.about-section {
  padding: $card-padding;
  margin-bottom: $card-gap;
}

.about-section-title {
  @include card-title;
  display: block;
  margin-bottom: $space-3;
}

.about-step {
  display: flex;
  gap: $space-2-half;
  margin-bottom: $space-3;
}

.about-step:last-child {
  margin-bottom: 0;
}

.about-step-no {
  width: 42rpx;
  height: 42rpx;
  flex: none;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: $color-primary;
  color: $color-text-inverse;
  font-size: $font-caption;
  font-weight: $font-weight-bold;
}

.about-step-copy {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}

.about-step-title {
  color: $color-text-1;
  font-size: $font-body;
  font-weight: $font-weight-semibold;
}

.about-bullet {
  display: flex;
  gap: 14rpx;
  margin-bottom: $space-2;
  color: $color-text-2;
  font-size: $font-sm;
  line-height: 1.65;
}

.about-bullet:last-child {
  margin-bottom: 0;
}

.about-bullet-dot {
  color: $color-primary;
  font-size: $font-action;
  line-height: 1.3;
}

.about-paragraph {
  display: block;
  margin-bottom: 18rpx;
  color: $color-text-2;
  font-size: $font-sm;
  line-height: 1.75;
}

.about-paragraph:last-child {
  margin-bottom: 0;
}

.about-footer {
  display: block;
  text-align: center;
  padding: $space-half 0 $space-2-half;
}

.about-bottom-space {
  height: 32rpx;
}
</style>
