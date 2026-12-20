export const stages = ["灵感", "策划", "原型", "测试", "已发布", "搁置"];
export const template = [
  "定位与玩家",
  "核心循环与操作",
  "趣味与选择",
  "系统与关卡",
  "美术与交互",
  "目标平台与发行",
  "技术方案",
  "最小可玩版本",
  "迭代计划",
  "风险与反证",
  "评价与下一步",
]
  .map((x, i) => "## " + (i + 1) + ". " + x + "\n\n")
  .join("\n");
export function normalize(raw) {
  const clean = {};
  for (const k of ["title", "genre", "space", "body", "stage"]) {
    if (typeof raw?.[k] !== "string") throw Error("缺少字段 " + k);
    clean[k] = raw[k];
  }
  if (!clean.title.trim() || !stages.includes(clean.stage)) throw Error("请检查标题和进度");
  for (const k of ["weeks", "cost", "rating"]) {
    const n = raw[k];
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > (k === "rating" ? 10 : 1e9)))
      throw Error("估算值无效");
    clean[k] = n;
  }
  return clean;
}
export function parseMarkdown(body, name) {
  const line = (k) => body.match(new RegExp("^>\\s*" + k + "[｜|](.+)$", "m"))?.[1].trim() || "";
  const summary = line("制作摘要");
  const upper = (re) => {
    const m = summary.replaceAll(",", "").match(re);
    return m ? Number(m[2] || m[1]) : null;
  };
  return normalize({
    title: body.match(/^#\s+(.+)$/m)?.[1].trim() || name.replace(/\.[^.]*$/, ""),
    genre: line("主类型"),
    space: line("空间维度").split(/[|｜]/)[0],
    stage: "策划",
    body,
    weeks: upper(/MVP[：:]\s*(\d+(?:\.\d+)?)(?:\s*[-–—~至]\s*(\d+(?:\.\d+)?))?\s*周/i),
    cost: upper(/现金[：:]\s*[¥￥]?\s*(\d+(?:\.\d+)?)(?:\s*[-–—~至]\s*(\d+(?:\.\d+)?))?/),
    rating: upper(/综合[：:]\s*(\d+(?:\.\d+)?)/),
  });
}
export function toMarkdown(row) {
  const val = (x) => x ?? "待定";
  const header = "<!-- foundry-v1 -->";
  const body =
    row.body.startsWith(header) && row.body.includes("<!-- end-foundry -->")
      ? row.body.split("<!-- end-foundry -->").slice(1).join("<!-- end-foundry -->").replace(/^\n/, "")
      : row.body;
  return (
    header +
    "\n# " +
    row.title +
    "\n\n> 主类型｜" +
    row.genre +
    "\n> 空间维度｜" +
    row.space +
    "\n> 制作摘要｜MVP：" +
    val(row.weeks) +
    " 周｜现金：¥" +
    val(row.cost) +
    "｜综合：" +
    val(row.rating) +
    "/10\n<!-- end-foundry -->\n" +
    body
  );
}
