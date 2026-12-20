# Everyday Lab

三款可独立运行的中文应用。推荐 Python 3.10+、Node.js 24 和近期版本的 Chrome 或 Edge。

| 应用 | 功能 | 数据去向 |
| --- | --- | --- |
| [游戏新工厂](foundry/) | 创建与比较策划方案，估算工期和预算 | 文稿保存在浏览器 |
| [隔空分拣台](sorting/) | 抓取、搬运并归类六件标本 | 摄像头画面在浏览器内处理 |
| [语音工作台](voice/) | 中文转写与可选模型对话 | 录音在本机识别，确认发送才调用所选模型 |

## 本机运行

在仓库根目录任选一条命令，打开终端显示的地址。按 Ctrl+C 停止服务。每款应用使用独立的本机端口。

```sh
python serve.py foundry
python serve.py sorting
```

游戏新工厂也可以用 `python portable.py` 生成 `.local/foundry.html`，直接在浏览器打开。文件模式的存储取决于浏览器和文件路径。更换地址、清空浏览器或卸载前请及时备份重要文稿。

### 游戏新工厂

新建时提供十一节提纲。支持批量导入 UTF-8 Markdown、纯文本或本应用的 JSON 备份。完全相同的条目会跳过，同名但内容不同的原稿会保留。可勾选两到三份方案对比。时间和预算区间用上限统计，未填写项不计入合计。每批文件上限 4 MiB，实际容量取决于浏览器。

将下列示例存为 `demo.md` 即可导入。没有元数据的文稿也会保留正文。

```markdown
# 沿河邮局
> 主类型｜路线规划
> 空间维度｜2D
> 制作摘要｜MVP：2–3 周｜现金：¥100–200｜综合：7.5/10

## 第一轮验证
玩家能否从第一次送信中理解涨潮规律？
```

「导出文稿」生成含元数据和正文的 Markdown，「备份全部」生成完整 JSON。导出文件未加密，请在分享前检查原文。

### 隔空分拣台

默认可用鼠标、键盘或触屏。按空格抓起标本，按 1、2、3 投入金属、木材、玻璃托盘。Esc 取消。

摄像头模式需要在仓库根目录先执行 `python models.py sorting`。重新加载后点击「开启摄像头」，授权后用食指对准标本，握拳或捏合抓起，移动手掌，张开手投放。详见[操作说明](sorting/README.md)。

### 语音工作台

在仓库根目录执行以下命令。语音识别依赖 sherpa-onnx 原生模块和中文模型，仅使用文字对话可跳过第一条。

```sh
python models.py voice
cd voice
npm ci --ignore-scripts
npm start
```

打开[本机语音工作台](http://127.0.0.1:8313/)。点击「开始说话」授权录音。停顿三秒或手动结束后，音频传到本机回环服务，在内存里识别并填入输入框。未配置模型时仍可转写。

如需对话，复制同目录的 `.env.example` 为 `.env`，填写所需字段并重启服务。

| 字段 | 含义 |
| --- | --- |
| `CHAT_BASE_URL` | 兼容 Chat Completions 的基础地址，如 `https://api.example.org/v1`。只接受 HTTPS 或本机回环 HTTP，末尾不加 `/chat/completions` |
| `CHAT_MODEL` | 模型标识 |
| `CHAT_API_KEY` | 服务需要认证时填写，仅服务端读取 |
| `PORT` | 默认 8313 |

「确认发送」会把当前文字和最近四轮对话提交到所选模型服务。音频不随对话发送。本机服务不记录对话正文，第三方服务的日志与计费由提供方决定。朗读默认关闭，只列出浏览器标为本机的声音。请勿提交 `.env`、录音、私人文稿或聊天记录。

## 验证

先完成上述语音应用的 `npm ci`，再回到仓库根目录运行单元测试。

```sh
node --test sorting/tests/gestures.mjs tests/creative.mjs tests/voice.mjs
```

浏览器测试使用模拟摄像头和模拟模型接口。可设置 `CHROME_PATH` 指定已有浏览器，或安装 Chromium。默认测试文字对话，安装语音模型后可设置 `TEST_WAV` 指向自制语音测试文件以增加转写验证。

```sh
python models.py sorting
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/browser.cjs
```

## 许可与外部资源

原创代码与图形采用 [MIT](LICENSE)。仓库不包含第三方模型和运行库，[下载脚本](models.py) 按固定摘要校验文件。外部依赖与模型按各自条款使用。

- 视觉部分使用 [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.21) 和 [Gesture Recognizer](https://www.kaggle.com/models/mediapipe/gesture-recognizer)。
- 语音部分使用 [Express](https://expressjs.com/)、[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 和 [Paraformer 中文小模型](https://huggingface.co/csukuangfj/sherpa-onnx-paraformer-zh-small-2024-03-09)。
