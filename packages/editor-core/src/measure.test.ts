import { expect, test } from 'vitest'
import type { EditorView } from '@codemirror/view'
import { requestMeasureKeepingAnchor } from './measure'

interface Fake {
  top: number
  scrollTop: number
  pending: { read: () => void; write: () => void } | null
}

function fakeView(fake: Fake): EditorView {
  return {
    state: { selection: { main: { head: 10 } } },
    lineBlockAt: () => ({ from: 0, top: fake.top }),
    scrollDOM: {
      get scrollTop() {
        return fake.scrollTop
      },
      set scrollTop(value: number) {
        fake.scrollTop = value
      },
    },
    requestMeasure(spec: { read?: () => void; write?: () => void }) {
      fake.pending = {
        read: spec.read ?? (() => undefined),
        write: spec.write ?? (() => undefined),
      }
    },
  } as unknown as EditorView
}

test('同一测量帧内按块高差补 scrollTop：锚点相对位置不变', () => {
  const fake: Fake = { top: 300, scrollTop: 120, pending: null }
  const view = fakeView(fake)
  requestMeasureKeepingAnchor(view)
  // 差量在 write 里读：模拟测量阶段块变高 50。
  fake.top = 350
  fake.pending?.write()
  expect(fake.scrollTop).toBe(170)
})

test('高度没变：不写 scrollTop（不产生多余滚动事件）', () => {
  const fake: Fake = { top: 300, scrollTop: 120, pending: null }
  const view = fakeView(fake)
  requestMeasureKeepingAnchor(view)
  fake.pending?.write()
  expect(fake.scrollTop).toBe(120)
})
