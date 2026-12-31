import { readFileSync } from 'node:fs'
import { YAMLMap, isMap, isSeq, parseDocument } from 'yaml'
import { getNode, getValue } from './yaml-node.js'

export function parsePluginPatch(content) {
  const doc = parseDocument(content || '')
  if (doc.errors.length) throw new Error(`profile patch YAML 无法解析：${doc.errors[0].message}`)
  if (!isSeq(doc.contents)) throw new Error('profile patch 必须是 YAML 列表')
  return doc
}

export function findPluginEntry(doc, { name, id } = {}) {
  for (const item of doc.contents?.items ?? []) {
    const insert = getNode(item, 'insert')
    if (isSeq(insert)) {
      if (name === '' || name === undefined) continue
      for (const entry of insert.items) {
        if (!isMap(entry)) continue
        if (getValue(entry, 'name') === name) return { entry, form: 'insert' }
      }
      continue
    }
    if (!isMap(item) || typeof id !== 'string' || id === '') continue
    if (getValue(item, 'id') === id) return { entry: item, form: 'override' }
  }
  return null
}

export function readConfigKeyFromPatch(content, configKey, identity = {}) {
  const doc = parsePluginPatch(content)
  const found = findPluginEntry(doc, identity)
  if (found === null) return undefined
  return getValue(getNode(found.entry, 'config'), configKey)
}

export function writeConfigKey(content, configKey, valueNode, identity = {}) {
  const doc = parsePluginPatch(content)
  const found = findPluginEntry(doc, identity)

  if (found === null) {
    if (typeof identity.id !== 'string' || identity.id === '') {
      throw new Error(`找不到 name 为 ${identity.name} 的插件条目，也没有条目 id：无法定位自己的配置`)
    }
    if (valueNode === null) return content
    const entry = new YAMLMap()
    entry.set('id', identity.id)
    const config = new YAMLMap()
    config.set(configKey, valueNode)
    entry.set('config', config)
    doc.contents.items.push(entry)
    return doc.toString({ flowCollectionPadding: false })
  }

  const entry = found.entry
  const existingConfig = getNode(entry, 'config')
  const config = isMap(existingConfig) ? existingConfig : new YAMLMap()

  if (valueNode === null) {
    config.delete(configKey)
  } else {
    const existing = getNode(config, configKey)
    if (existing !== undefined && !isMap(existing)) {
      throw new Error(`config.${configKey} 必须是映射（键值对），当前是：${JSON.stringify(getValue(config, configKey))}`)
    }
    config.set(configKey, valueNode)
  }

  if (config.items.length === 0) {
    if (found.form === 'override') {
      entry.delete('config')
      if ((entry.items ?? []).length <= 1) doc.contents.items = doc.contents.items.filter((item) => item !== entry)
    } else {
      entry.delete('config')
    }
  } else if (!isMap(existingConfig)) {
    entry.set('config', config)
  }
  return doc.toString({ flowCollectionPadding: false })
}

export function pluginPatchIdentity() {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    const name = typeof pkg.name === 'string' ? pkg.name : ''
    const doc = parseDocument(readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8'))
    for (const item of doc.contents?.items ?? []) {
      const insert = getNode(item, 'insert')
      if (!isSeq(insert)) continue
      for (const entry of insert.items) {
        if (!isMap(entry)) continue
        if (getValue(entry, 'name') !== name) continue
        const id = getValue(entry, 'id')
        return { name, id: typeof id === 'string' ? id : '' }
      }
    }
    return { name, id: '' }
  } catch {
    return { name: '', id: '' }
  }
}
