// Exa engine: REST when a key is configured, keyless MCP otherwise.
import { TAVILY_URL, FIRECRAWL_URL, isFirecrawlKeylessRefusal, markFirecrawlKeylessBlocked, PARALLEL_URL, PARALLEL_MCP_URL, PARALLEL_USER_AGENT, KEENABLE_URL, KEENABLE_MCP_URL, SERPBASE_URL, SERPLY_URL, OUTCRAWL_URL, YOUCOM_URL, YOUCOM_FREE_URL, YOUCOM_KEYS_LINK, isoDaysAgo, parseTimeRange, approximateTimeRange, uniqueSources } from "./shared.js";
import { parseMcpResponseText } from "../mcp_adapter.js";
import { EXA_MCP_URL } from "./shared.js";
import { proxyFetch } from "../proxy_fetch.js";

export async function searchExa(query, maxResults, apiKey, timeRange, signal) {
  if (!apiKey) throw new Error("Exa search requires EXA_API_KEY");
  const body = {
    query,
    type: "auto",
    contents: { highlights: { highlightsPerUrl: 1 } },
    ...(maxResults !== undefined ? { numResults: maxResults } : {}),
  };
  // Exa 时间过滤：startPublishedDate（ISO 日期；支持任意天数和绝对日期）
  if (timeRange) {
    if (timeRange.after) body.startPublishedDate = timeRange.after;
    else if (timeRange.days !== undefined) body.startPublishedDate = isoDaysAgo(timeRange.days);
  }
  const response = await proxyFetch("https://api.exa.ai/search", {
    method: "POST",
    redirect: "error",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
      accept: "application/json",
      "user-agent": "deepseek-harness/free-search",
    },
    body: JSON.stringify(body),
    ...(signal !== undefined ? { signal } : {}),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (response.status === 401) {
      throw new Error("Exa API key is invalid (HTTP 401) - update it in Settings > Plugins > Free Search");
    }
    if (response.status === 402) {
      throw new Error(`Exa quota/billing error (HTTP 402) - the key is valid, but its team has no usable credits or hit a usage limit; check usage/credits for the key's team at dashboard.exa.ai. ${detail.slice(0, 200)}`);
    }
    throw new Error(`Exa API error (HTTP ${response.status}): ${detail.slice(0, 200)}`);
  }
  const data = await response.json();
  const sources = (data.results ?? [])
    .map((result) => {
      const snippet = result.highlights?.find((h) => h.trim().length > 0);
      if (!snippet) return null;
      return {
        url: result.url,
        ...(result.title ? { title: result.title } : {}),
        snippet,
        ...(result.publishedDate ? { publishedAt: result.publishedDate } : {}),
      };
    })
    .filter(Boolean);
  return { sources: uniqueSources(sources, maxResults ?? 10), truncated: false };
}

// Exa keyless MCP: the endpoint has no date parameter, so the window is enforced on results.

const DAY_MS = 86_400_000;
/**
 * Drop results that are provably outside the requested window. The MCP endpoint
 * has no date parameter, and its `Published` field is date-only, so a sub-day
 * window gets one day of slack: the point is to remove months-old news, not to
 * reject today's date.
 */
function withinTimeWindow(publishedAt, timeRange) {
  if (!timeRange) return true;
  const date = Date.parse(String(publishedAt ?? ""));
  if (!Number.isFinite(date)) return true;
  if (typeof timeRange.after === "string" && timeRange.after !== "") {
    const start = Date.parse(timeRange.after);
    return !Number.isFinite(start) || date >= start;
  }
  const days = Number(timeRange.days);
  if (Number.isFinite(days) && days > 0) return date >= Date.now() - days * DAY_MS - DAY_MS;
  return true;
}

export async function searchExaMCP(query, maxResults, timeRange, signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);
  let response;
  try {
    response = await proxyFetch(EXA_MCP_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: "tools/call",
        params: { name: "web_search_exa", arguments: { query, numResults: maxResults ?? 5 } },
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(`Exa MCP request failed: ${error?.message ?? String(error)}`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
  if (!response.ok) throw new Error(`Exa MCP error (HTTP ${response.status})`);
  const text = await response.text();
  // 解析 SSE 格式：event: message\ndata: {...}
  const lines = text.split("\n");
  let json = null;
  for (const line of lines) {
    if (line.startsWith("data: ")) {
      try {
        json = JSON.parse(line.slice(6));
        break;
      } catch {}
    }
  }
  if (!json || json.error) {
    throw new Error(`Exa MCP error: ${json?.error?.message ?? "no data"}`);
  }
  const content = json.result?.content ?? [];
  const sources = [];
  const textBlocks = content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  const isRateLimitText = (value) =>
    /\b(?:hit|exceeded|reached)\b[\s\S]{0,40}\brate limit\b|free mcp rate limit|too many requests/i.test(String(value ?? ""));
  if (json.result?.isError === true) {
    const detail = textBlocks.replace(/\s+/g, " ").trim().slice(0, 200) || "upstream returned isError";
    throw new Error(isRateLimitText(detail) ? `Exa MCP rate limit (HTTP 429): ${detail}` : `Exa MCP error: ${detail}`);
  }
  // 解析 "Title: X\nURL: Y\nPublished: Z\nHighlights:\n..."
  const blocks = textBlocks.split(/\n(?=Title:)/);
  for (const block of blocks) {
    const title = block.match(/^Title: (.+)$/m)?.[1];
    const url = block.match(/^URL: (\S+)$/m)?.[1];
    const published = block.match(/^Published: (.+)$/m)?.[1];
    const highlights = block.split(/^Highlights:$/m)[1]?.split("\n").filter((l) => l.trim() && !l.trim().startsWith("...")).slice(0, 3).join(" ");
    if (!url) continue;
    sources.push({
      url,
      ...(title ? { title } : {}),
      ...(highlights ? { snippet: highlights.slice(0, 300) } : {}),
      // 只保留日期形态（ISO 或 YYYY-MM-DD），过滤 "N/A" 等占位符
      ...(published && /^\d{4}-\d{2}-\d{2}/.test(published) ? { publishedAt: published } : {}),
    });
  }
  // Exa's anonymous MCP endpoint signals rate limiting with HTTP 200 + plain text
  // (no JSON-RPC error, no Title: blocks). Surface it as 429 so cooldown/fallback fire.
  if (sources.length === 0 && isRateLimitText(textBlocks)) {
    const detail = textBlocks.replace(/\s+/g, " ").trim().slice(0, 200);
    throw new Error(`Exa MCP rate limit (HTTP 429): ${detail}`);
  }
  // The endpoint has no date parameter; drop dated results that fall outside the
  // requested window and let the chain fall through when nothing is left.
  const kept = timeRange ? sources.filter((source) => withinTimeWindow(source.publishedAt, timeRange)) : sources;
  return { sources: kept, truncated: false };
}
//#endregion
