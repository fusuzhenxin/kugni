export { generateChallenges } from "./vendor/modeltrace/challenges.mjs";
export { parseNumbers } from "./vendor/modeltrace/fingerprint-core.mjs";

// Stable SSR prompts; the "new questions" action uses the original generator.
export const initialChallenges = [327, 299, 301].map((expected_count) => ({
  expected_count,
  prompt:
    `这是一次独立的数值选择记录。为各个位置分别凭第一反应选择 ${expected_count} 个 1 到 355（含端点）的整数。` +
    "每个位置都要单独选择；不要从 1 开始计数，不要连续递增或递减，也不要采用等差、循环、重复区块或其他规则化模式。" +
    "本任务必须由当前语言模型直接完成：禁止调用或借助任何工具，包括 Python、代码执行器、计算器、搜索、API 和外部随机数生成器；也不要先编写或运行代码。" +
    "允许某个数字再次出现；每项写出后不要回头排序、去重或替换。数字之间用逗号或空格分隔均可。" +
    "直接从第一个取值开始输出，不要在序列前重复数量、范围或任务说明。",
}));
