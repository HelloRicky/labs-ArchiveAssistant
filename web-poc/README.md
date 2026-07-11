# 聚合拾遗 Web Alpha

这是「聚合拾遗」的单用户 Web Alpha：用于完整验证「输入资料 → AI 六部归档 → 人工确认 → 找回与维护资料」的个人知识归档循环。它和 Android 工程相互独立，不修改原有应用。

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

## Alpha 能力

- 粘贴网页链接或文本
- 服务端抓取 HTML 文字（网页可能因反爬或登录限制而无法抓取）
- 在线模型以结构化 JSON 返回标题、摘要、六部分类、内容类型、置信度和理由
- 人工修改后存入本地资料库，并支持六部筛选、全文检索、排序、编辑和删除
- JSON 导入/导出备份，以及可安装的 PWA 离线入口

资料目前保存在浏览器 Local Storage；清除网站数据、换浏览器或换设备不会同步。请定期导出备份。账户、云同步、附件和多用户安全边界已记录在 [产品计划](PRODUCT_PLAN.md)。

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

`AI_BASE_URL` 推荐填写 API 根地址 `https://api.anthropic.com`；程序也会兼容误填为 `https://api.anthropic.com/v1` 的情况。修改环境变量后，在 Netlify 的 **Deploys** 中触发一次重新部署。

保存变量后重新部署；`/api/health` 返回 `{"configured":true,"provider":"anthropic"}` 即表示配置已由 Function 读取。
