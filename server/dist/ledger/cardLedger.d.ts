/**
 * 打牌记账 · 账本纯函数（前后端同源，§7）
 *
 * 该文件是**唯一**的账本算法源。前端预览结算必须 import 同一份编译产物，禁止前端重写。
 * 金额全程整数分（cent），零浮点；方向由 from→to 表达；每条流水零和。
 */
/** 一条流水（账本原子） */
export interface Claim {
    /** 付款方 openId */
    fromOpenId: string;
    /** 收款方 openId */
    toOpenId: string;
    /** 金额（分，正整数） */
    amountCent: number;
    /** 状态：active 有效 / reversed 已冲销 */
    status: 'active' | 'reversed';
}
/** 某人的净额（分） */
export interface Balance {
    openId: string;
    /** 净额：正值 = 净收（别人欠 TA 钱），负值 = 净付（TA 欠别人钱） */
    netCent: number;
}
/** 一笔转账指令 */
export interface Transfer {
    from: string;
    to: string;
    amountCent: number;
}
/**
 * 从 active 流水计算每人的净额。
 *
 * net(o) = Σ incoming(o) − Σ outgoing(o)
 * 因每条流水零和，Σ_o net(o) ≡ 0。
 *
 * 只统计 status === 'active' 的流水（reversed 的已被冲销，不算）。
 * 返回数组按 openId 字典序升序（确定性）。
 */
export declare function computeBalances(claims: Claim[]): Balance[];
/**
 * 校验净额是否恒为零（账本完整性）。
 *
 * 返回 true 表示 Σ net === 0（合法），false 表示账本被写坏。
 */
export declare function validateZeroSum(balances: Balance[]): boolean;
/**
 * 贪心最少转账（确定性，≤n−1 笔）。
 *
 * 算法：
 *  1. 债权人（net > 0）按 (net 降序, openId 升序) 排序
 *  2. 债务人（net < 0）按 (|net| 降序, openId 升序) 排序
 *  3. 双指针：取最大债权人 ↔ 最大债务人，amount = min(两方净的绝对值)
 *  4. 归零出队，重复至两边空
 *
 * tie-break 一律 openId 字典序 → 同账本在任何端任何时刻算出完全相同的方案。
 * 不保证全局最少笔数（子集和 NP-hard），v1 标注"贪心近似"。
 */
export declare function minimizeTransfers(balances: Balance[]): Transfer[];
/**
 * 分数模式下：把各家分数（score）乘以 unitCent 转成分（cent），然后计算转账方案。
 *
 * 1. 先调 roundScoresToCents 把分数转成整数分
 * 2. 构建虚拟流水（正分数的人付给负分数的人，或更准确地说：
 *    按净额计算转账）
 * 3. 返回 minimizeTransfers 的结果
 *
 * 注意：分数模式下，score 是带符号整数（正 = 赢，负 = 输，0 = 平），
 * 零和不变量：Σ score × unitCent === 0（前提 Σ score === 0）。
 */
export declare function splitScores(scores: Record<string, number>, unitCent: number): Transfer[];
/**
 * 分数 → 整数分（cent），四舍五入 + 余数补平。
 *
 * 规则（§2.4 第 2 条）：
 *  1. 每家 amountCent = round(score × unitCent)
 *  2. 余数 = 0 − Σ amountCent（因为 Σ score × unitCent 应为 0 但 round 后可能有偏差）
 *  3. 余数按 |score| 最大优先、并列 openId 字典序小优先，逐个 ±1 补平
 *
 * 前提：unitCent 为整数（分），score 为整数（分数）。
 * 若 unitCent = 0，直接返回 { [openId]: score }（分数模式退化为直接金额）。
 */
export declare function roundScoresToCents(scores: Record<string, number>, unitCent: number): Record<string, number>;
//# sourceMappingURL=cardLedger.d.ts.map