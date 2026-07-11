# 聚合拾遗 Web POC

这是用于验证「输入资料 → AI 六部归档 → 人工确认 → 浏览资料库」流程的移动端 Web POC。它和 Android 工程相互独立，不修改原有应用。

## 启动

```bash
cd web-poc
cp .env.example .env
npm run dev
```

未配置 `AI_API_KEY` 时，应用使用本地演示归纳器，因此可以先验证界面与人工确认流程。配置 API 后，服务端会调用在线模型；API Key 不会发送给浏览器。

## 在 iPhone / iPad 打开

电脑和手机需要连接同一 Wi-Fi。启动后，终端会显示一个局域网地址（如 `http://192.168.1.20:4173`），在 Safari 打开它即可。

如果 macOS 防火墙弹窗出现，请允许 Node 接受本地网络连接。此服务仅用于本机 POC，不应直接暴露到公网。

## POC 范围

- 粘贴网页链接或文本
- 服务端抓取 HTML 文字（网页可能因反爬或登录限制而无法抓取）
- 在线模型以结构化 JSON 返回标题、摘要、六部分类、内容类型、置信度和理由
- 人工修改后存入当前浏览器的本地资料库

资料目前保存在浏览器 Local Storage；清除网站数据会删除 POC 内的归档记录。正式产品再迁移到账号体系或 CloudKit。

## Netlify 部署

仓库根目录已有 `netlify.toml`，会把 `web-poc/public` 部署为静态网站，并将 `/api/analyze`、`/api/health` 路由到 Netlify Functions。

在 Netlify 项目环境变量中设置以下值即可启用真实在线模型：

- `AI_PROVIDER`：`anthropic` 或 `openai-compatible`
- `AI_BASE_URL`
- `AI_API_KEY`
- `AI_MODEL`

若没有设置，它仍可正常部署和试用，但会展示“演示归纳”。

### Claude 配置

Claude 使用 Anthropic Messages API，不兼容 OpenAI Chat Completions 的请求格式。使用 Claude 时，请在 Netlify 设置：

```text
AI_PROVIDER=anthropic
AI_BASE_URL=https://api.anthropic.com
AI_API_KEY=你的 Anthropic API Key
AI_MODEL=claude-sonnet-4-20250514
```

保存变量后重新部署；`/api/health` 返回 `{"configured":true,"provider":"anthropic"}` 即表示配置已由 Function 读取。
