import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { checkArgs } from '../src/args.js'
import { apply } from '../src/index.js'
import { registerLoginControl } from '../src/wechat/control.js'

const schema = { type: 'object', properties: { action: { type: 'string', enum: ['status', 'start', 'refresh'] } }, required: ['action'] }

describe('工具参数枚举', () => {
  it('拒绝未声明的操作', () => {
    expect(checkArgs(schema, { action: 'unsupported-action' }).problems).toEqual([expect.stringContaining('action')])
  })
  it.each(['status', 'start', 'refresh'])('接受明确声明的 %s', action => {
    expect(checkArgs(schema, { action }).problems).toEqual([])
  })
  it('先做现有类型整理，再比较枚举，不改变数字字符串兼容行为', () => {
    expect(checkArgs({ type: 'object', properties: { code: { type: 'string', enum: ['1', '2'] } } }, { code: 1 }))
      .toEqual({ args: { code: '1' }, problems: [] })
  })
  it('嵌套数组中的枚举也指出准确位置', () => {
    expect(checkArgs({ type: 'object', properties: { rows: { type: 'array', items: { type: 'object',
      properties: { direction: { type: 'string', enum: ['in', 'out'] } },
    } } } }, { rows: [{ direction: 'sideways' }] }).problems).toEqual([expect.stringContaining('rows[0].direction')])
  })

  it('真实注册的微信工具在控制器执行前拒绝非法枚举', async () => {
    const home = mkdtempSync(join(tmpdir(), 'qianlai-enum-'))
    const original = process.env.DSH_HOME
    process.env.DSH_HOME = home
    const run = vi.fn(async () => ({ status: 'disconnected' as const }))
    const off = registerLoginControl(join(home, 'moneycome'), { run })
    const tools = new Map<string, { execute(args: Record<string, unknown>): Promise<unknown> }>()
    let dispose = () => {}
    try {
      apply({ effect: fn => { dispose = fn() }, tools: { register: tool => { tools.set(tool.name, tool); return () => {} } } }, { bookPath: join(home, 'book.sqlite') })
      expect(await tools.get('moneycome_wechat')!.execute({ action: 'unsupported-action' })).toMatchObject({ accepted: false, code: 'ARGUMENT_INVALID' })
      expect(run).not.toHaveBeenCalled()
      expect(await tools.get('moneycome_wechat')!.execute({ action: 'status' })).toMatchObject({ accepted: true, status: 'disconnected' })
      expect(run).toHaveBeenCalledTimes(1)
      expect(tools.get('moneycome_read_upload')).toBeDefined()
    } finally {
      dispose(); off()
      if (original === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = original
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('强制校验 schema.minimum 与 schema.maximum，且 moneycome_read_upload 描述包含 XML/OFD', async () => {
    const minSchema = {
      type: 'object',
      properties: {
        matterId: { type: 'integer', minimum: 1 },
        version: { type: 'integer', minimum: 1, maximum: 99 },
      },
      required: ['matterId'],
    }
    expect(checkArgs(minSchema, { matterId: 0 }).problems).toEqual([expect.stringContaining('不能小于 1')])
    expect(checkArgs(minSchema, { matterId: -3 }).problems).toEqual([expect.stringContaining('不能小于 1')])
    expect(checkArgs(minSchema, { matterId: 1, version: 100 }).problems).toEqual([expect.stringContaining('不能大于 99')])
    expect(checkArgs(minSchema, { matterId: 1, version: 2 }).problems).toEqual([])

    const home = mkdtempSync(join(tmpdir(), 'qianlai-min-'))
    const registered: { name: string; description: string; execute(args: Record<string, unknown>): Promise<unknown> }[] = []
    let dispose = () => {}
    try {
      apply(
        { effect: fn => { dispose = fn() }, tools: { register: tool => { registered.push(tool as never); return () => {} } } },
        { bookPath: join(home, 'book.sqlite') },
      )
      const uploadTool = registered.find(t => t.name === 'moneycome_read_upload')
      expect(uploadTool?.description).toContain('XML')
      expect(uploadTool?.description).toContain('OFD')
      const archiveTool = registered.find(t => t.name === 'moneycome_material_archive')
      expect(await archiveTool!.execute({ matterId: 0 })).toMatchObject({ accepted: false, code: 'ARGUMENT_INVALID' })
    } finally {
      dispose()
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('默认剥离未声明参数，additionalProperties: false 时直接拒绝，并拦截超出安全精度或科学计数法的数字转字符串', () => {
    const normalSchema = {
      type: 'object',
      properties: {
        invoiceNumber: { type: 'string' },
        amount: { type: 'string' },
      },
    }
    expect(checkArgs(normalSchema, { invoiceNumber: '123456', confirmed: true, extra: 1 })).toEqual({
      args: { invoiceNumber: '123456' },
      problems: [],
    })

    const strictSchema = {
      type: 'object',
      properties: { fileIndex: { type: 'integer' } },
      additionalProperties: false,
    }
    expect(checkArgs(strictSchema, { fileIndex: 1, path: '/etc/passwd' }).problems)
      .toEqual([expect.stringContaining('path')])

    // 超过 MAX_SAFE_INTEGER 或科学计数法转字符串会被拦截，正常整数与小数保留兼容
    expect(checkArgs(normalSchema, { invoiceNumber: Number.MAX_SAFE_INTEGER }).problems).toEqual([])
    expect(checkArgs(normalSchema, { invoiceNumber: 9007199254740992 }).problems)
      .toEqual([expect.stringContaining('invoiceNumber')])
    expect(checkArgs(normalSchema, { amount: 1e21 }).problems)
      .toEqual([expect.stringContaining('amount')])
    expect(checkArgs(normalSchema, { amount: 1e-7 }).problems)
      .toEqual([expect.stringContaining('amount')])
    expect(checkArgs(normalSchema, { amount: 12345.67 })).toEqual({
      args: { amount: '12345.67' },
      problems: [],
    })
  })
})
