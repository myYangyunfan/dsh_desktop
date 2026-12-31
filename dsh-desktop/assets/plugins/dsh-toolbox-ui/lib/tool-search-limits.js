/** ToolSearch 对外设置字段的单一范围定义，由宿主校验与 RPC 元数据共同消费。 */
export const TOOL_SEARCH_LIMITS = Object.freeze({
  maxResults: Object.freeze({ min: 1 }),
  maxCatalogChars: Object.freeze({ min: 1 }),
  maxDiscovered: Object.freeze({ min: 1 }),
  extraProtection: Object.freeze({ min: 0, max: 4 }),
})
