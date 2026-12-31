// 按契约表装配 Typert Remote 装饰器（wire 上的方法集合）。
//
// 为什么要有这一层：两个 gateway 是 tsc 的产物，装饰器已经被降级成每个方法两行脚手架
// （`_x_decorators = [Remote("x")]` + `__esDecorate(...)`）。那份清单与 lib/rpc-contract.js
// 的 MCP_METHODS / SKILL_METHODS 逐字重复——表里加一个方法要再抄一遍，抄错一个字母就静默
// 偏离契约（wire 上多一个没人认领的 endpoint，或者少一个）。现在"哪些方法上 wire、叫什么、
// 什么顺序"只在契约表里写一次，实现留在类里。
//
// 两条不变量：
//   1. 标记顺序 = 表里的顺序。`__esDecorate` 按调用顺序把 initializer 追加进
//      `_instanceExtraInitializers`，构造函数末尾的 `__runInitializers` 按同一顺序执行，
//      `mark()` 再按顺序追加标记——网关正是按这个顺序发现 endpoint。
//   2. 表里的每个名字都必须是原型上的**自有**方法。`__esDecorate(ctor, null, …)` 找不到描述符
//      时退化成 `{}`，最后 `Object.defineProperty(prototype, name, {})`：名字写错一个字母，得到
//      的是原型上一个 undefined 成员，而标记照样登记——wire 上有 endpoint、调用时才炸，且
//      "原型方法集合 = 契约"那条用例也是绿的（名字两边都在）。装饰器逐条贴在方法上时这条由
//      编译器保证；改成表驱动之后必须自己保住，所以这里显式断言，不做静默兜底。
import { Remote } from '@deepseek-ai/dsh-typert-protocol'

/**
 * 把一份契约表装配成网关类上的 Remote 标记。
 *
 * @param {Function} ctor 网关类（静态块里的 `this`）
 * @param {{ method: string }[]} methods 契约表里的一份（MCP_METHODS / SKILL_METHODS / COMPACTOR_METHODS）
 * @param {{ decorate?: Function, metadata?: object | undefined, initializers?: Function[] }} [options]
 *   传入 tsc 的 `decorate` 时沿用降级装饰器路径；省略 `decorate` 时直接驱动标准 `Remote(method)`
 *   装饰器并返回实例初始化函数，供纯 ESM 网关（无需手抄 `__decorate` 样板）在构造函数里调用。
 * @returns {(instance: object) => void} 实例初始化函数（在构造函数末尾调用以写入原型标记）。
 */
export function applyRemoteMethods(ctor, methods, options = {}) {
  const { decorate, metadata } = options
  const initializers = options.initializers ?? []
  const prototype = ctor.prototype
  for (const { method } of methods) {
    if (!Object.hasOwn(prototype, method) || typeof prototype[method] !== 'function') {
      throw new Error(
        `${ctor.name}.prototype 上没有方法 ${method}（契约表与实现必须一一对应）：` +
          `原型上只有 ${Object.getOwnPropertyNames(prototype).filter((name) => name !== 'constructor').join(', ')}`,
      )
    }
    if (typeof decorate === 'function') {
      decorate(ctor, null, [Remote(method)], { kind: 'method', name: method, static: false, private: false, metadata }, null, initializers)
    } else {
      Remote(method)(prototype[method], {
        kind: 'method',
        name: method,
        static: false,
        private: false,
        addInitializer(fn) { initializers.push(fn) },
      })
    }
  }
  return (instance) => {
    for (const init of initializers) init.call(instance)
  }
}
