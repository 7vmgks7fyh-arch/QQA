async function getX(url) {
  const { ProxyAgent, fetch } = await import("undici")
  const proxy = new ProxyAgent("http://127.0.0.1:7890")
  const res = await fetch(url, { dispatcher: proxy, headers: { "User-Agent": "Mozilla/5.0" } })
  const text = await res.text()
  return { status: res.status, text }
}
export function setup(api) {
  api.registerTool({
    id: "x_get",
    description: "读取公开X页面",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "公开X页面URL" }
      },
      required: ["url"]
    },
    name: "X公开内容",
    execute: async ({ url }, ctx) => {
      const data = await getX(url); const links = extractLinks(data.text)
      if (!links.length) return { ok: false, status: data.status, links: [] }
      await ctx.sender.sendTextBatch(ctx.chatKey, links)
      return { ok: data.status === 200, status: data.status, links }
    }
  })
}
