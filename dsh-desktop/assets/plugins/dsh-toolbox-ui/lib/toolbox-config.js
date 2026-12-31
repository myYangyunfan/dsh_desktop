import { z } from 'zod'
import { ToolSearchConfigSchema } from './tool-search-settings.js'
import { COMPACTOR_CONFIG_KEY, CompactorConfigSchema } from './compactor/config.js'

export const ToolboxConfigSchema = z.object({
  ...ToolSearchConfigSchema.unwrap().shape,
  [COMPACTOR_CONFIG_KEY]: CompactorConfigSchema.optional(),
}).strict().default({})
