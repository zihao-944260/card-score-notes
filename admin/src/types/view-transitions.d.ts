/**
 * DOM 环境补丁：View Transitions 与 content-visibility
 *
 * 项目的 TypeScript 是 5.4.5，其 lib.dom 还没有这两项（Chrome 111+ 才稳定）。
 * liquid-glass 光带引擎（vendored，MIT 原文）依赖它们，这里补声明而不是去改第三方源码——
 * 保持源码与上游一字一致，重新取包时不会有合并冲突。
 * 运行时能力仍由引擎自己的 `typeof document.startViewTransition === 'function'` 判断兜底。
 */
export {}

declare global {
  interface ViewTransition {
    finished: Promise<void>
    ready: Promise<void>
    updateCallbackDone: Promise<void>
    skipTransition(): void
  }

  interface Document {
    startViewTransition(callback?: () => void | Promise<void>): ViewTransition
  }

  interface CSSStyleDeclaration {
    contentVisibility: string
  }
}
