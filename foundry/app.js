import { stages, normalize, parseMarkdown, toMarkdown, template } from "./data.mjs";
const $ = (s) => document.querySelector(s),
  key = "foundry.library.v1";
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const selected = new Set();
let timer;
function tell(text) {
  clearTimeout(timer);
  const node = $("dialog").open ? $("#sheet output") : $("body>output");
  node.textContent = text;
  timer = setTimeout(() => (node.textContent = ""), 4500);
}
const fresh = () => ({
  title: "",
  genre: "",
  space: "2D",
  stage: "灵感",
  weeks: null,
  cost: null,
  rating: null,
  body: template,
});
const example = {
  ...fresh(),
  title: "沿河邮局 · 示例",
  genre: "路线规划",
  weeks: 3,
  cost: 200,
  rating: 7.5,
  body: "## 核心循环\n每天挑选五封信，在潮水淹没小路前抵达港口。\n\n## 最小可玩版本\n三处码头、两次涨潮，先验证等待与绕路是否同样有趣。",
};
let library = JSON.parse(localStorage.getItem(key) || "null") ?? [example];
function store(next) {
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    tell("保存失败。请检查空间或导出后减少条目。");
    return false;
  }
  library = next;
  selected.clear();
  $("dialog").close();
  render();
  return true;
}
const count = (n, unit = "") => (n == null ? "待定" : n.toLocaleString() + unit);
function render() {
  const term = $("#query").value.trim().toLowerCase(),
    sort = $("#sort").value,
    stage = $("#stage").value;
  const rows = library
    .map((v, i) => ({ ...v, i }))
    .filter(
      (v) =>
        (!stage || v.stage === stage) &&
        [v.title, v.genre, v.space, v.body].join(" ").toLowerCase().includes(term),
    );
  if (sort !== "updated")
    rows.sort((a, b) =>
      a[sort] == null
        ? Number(b[sort] != null)
        : b[sort] == null
          ? -1
          : sort === "rating"
            ? b.rating - a.rating
            : a[sort] - b[sort],
    );
  const total = (k) => rows.reduce((sum, x) => sum + (x[k] || 0), 0).toLocaleString();
  $("#summary").textContent =
    `${rows.length} / ${library.length} 份方案　·　已填估算合计 ${total("weeks")} 周　¥ ${total("cost")}`;
  $("main").innerHTML =
    rows
      .map(
        (r) => `<article>
 <div><small>${esc(r.stage)}　${esc(r.space)}</small><b>${r.rating == null ? "待评分" : r.rating + " / 10"}</b></div>
 <h2>${esc(r.title)}</h2><p>${esc(r.genre || "未分类")}</p>
 <div><span>估算 ${count(r.weeks, " 周")}</span><span>预算 ${count(r.cost, " 元")}</span></div>
 <div><label><input type="checkbox" data-check="${r.i}" ${selected.has(r.i) ? "checked" : ""}> 对比</label>
 <button data-edit="${r.i}">查看与编辑 ↗</button></div></article>`,
      )
      .join("") || "<p>暂无匹配项。新建方案或导入 Markdown 文件即可开始。</p>";
  $("#compare").textContent = "对比方案 " + selected.size + "/3";
}
function download(name, text, type) {
  const a = document.createElement("a");
  a.download = name.replace(/[\\/:*?"<>|]/g, "_");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function open(html) {
  $("#sheet").innerHTML = html + '<output role="status"></output>';
  $("dialog").showModal();
  $("dialog").scrollTop = 0;
  $("#back").onclick = () => $("dialog").close();
}
function edit(i) {
  const row = library[i] || fresh();
  open(`<form><div class="bar"><h2>${i == null ? "新建方案" : "编辑方案"}</h2><button type="button" id="back">关闭</button></div>
 ${[
   ["title", "标题"],
   ["genre", "类型"],
   ["space", "维度"],
   ["weeks", "原型周期（周）"],
   ["cost", "预算（元）"],
   ["rating", "评分（0–10）"],
 ]
   .map(
     ([k, label], j) =>
       `<label>${label}<input name="${k}" value="${esc(row[k])}" ${j === 0 ? "required" : ""} ${j >= 3 ? 'type="number" step="any" min="0"' : ""}></label>`,
   )
   .join("")}
 <label>进度<select name="stage">${stages.map((x) => `<option ${x === row.stage ? "selected" : ""}>${x}</option>`).join("")}</select></label>
 <label class="wide">方案正文 · Markdown<textarea name="body">${esc(row.body)}</textarea></label>
 <div class="bar"><button class="primary">保存到本机</button><button type="button" id="export">导出文稿</button>${i == null ? "" : '<button type="button" id="remove">移除</button>'}</div></form>`);
  const read = () => {
    const obj = Object.fromEntries(new FormData($("form")));
    for (const k of ["weeks", "cost", "rating"]) obj[k] = obj[k] === "" ? null : Number(obj[k]);
    return normalize(obj);
  };
  $("form").onsubmit = (e) => {
    e.preventDefault();
    try {
      if (store([read(), ...library.filter((_, j) => j !== i)])) tell("已保存");
    } catch (err) {
      tell(err.message);
    }
  };
  $("#export").onclick = () => {
    try {
      const v = read();
      download(v.title + ".md", toMarkdown(v), "text/markdown");
    } catch (err) {
      tell(err.message);
    }
  };
  if (i != null)
    $("#remove").onclick = () => {
      if (confirm("从本机移除这份方案？")) store(library.filter((_, j) => j !== i));
    };
}
$("#stage").innerHTML =
  '<option value="">全部进度</option>' + stages.map((s) => "<option>" + s + "</option>").join("");
for (const k of ["#query", "#stage", "#sort"]) $(k).oninput = render;
$("#new").onclick = () => edit();
$("main").onclick = (e) => {
  if (e.target.dataset.edit != null) edit(+e.target.dataset.edit);
};
$("main").onchange = (e) => {
  const index = +e.target.dataset.check;
  if (!e.target.checked) selected.delete(index);
  else if (selected.size < 3) selected.add(index);
  else tell("一次最多对比三份");
  render();
};
$("#compare").onclick = () => {
  if (selected.size < 2) return tell("请先选择两到三份方案");
  open(
    '<div class="bar"><h2>制作对比</h2><button id="back">关闭</button></div><table>' +
      [
        ["标题", "title"],
        ["进度", "stage"],
        ["类型", "genre"],
        ["维度", "space"],
        ["周数", "weeks"],
        ["元", "cost"],
        ["评分", "rating"],
      ]
        .map(
          ([n, k]) =>
            "<tr><th>" +
            n +
            "</th>" +
            [...selected].map((i) => "<td>" + esc(library[i][k] ?? "待定") + "</td>").join("") +
            "</tr>",
        )
        .join("") +
      "</table>",
  );
};
$("#save").onclick = () =>
  download("foundry.json", JSON.stringify(library, null, 2), "application/json");
$("#load").onclick = () => $("#files").click();
$("#files").onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  if (!files.length) return;
  try {
    if (files.reduce((s, f) => s + f.size, 0) > 4 * 1024 * 1024)
      throw Error("单批文件请控制在 4 MiB 内");
    const next = [];
    for (const f of files) {
      const text = await f.text();
      if (/\.json$/i.test(f.name)) {
        const records = JSON.parse(text);
        if (!Array.isArray(records)) throw Error("备份格式无效");
        for (const r of records) next.push(normalize(r));
      } else next.push(parseMarkdown(text, f.name));
    }
    const known = new Set(library.map((r) => JSON.stringify(normalize(r))));
    const incoming = next.filter((r) => {
      const k = JSON.stringify(r);
      if (known.has(k)) return false;
      known.add(k);
      return true;
    });
    if (store([...incoming, ...library]))
      tell("已新增 " + incoming.length + " 份，完全相同的方案已跳过");
  } catch (err) {
    tell("未导入。" + err.message);
  }
};
render();
