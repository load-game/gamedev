import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'vite-plus/test'
import {
  normalizeLocalLabelStyle,
  createLocalLabelStyleState,
  localMessageFrame,
  createPlayerLabelNodes,
} from '../../packages/core/extras/localLabelStyle.js'

const style = color => ({
  nameTag: { image: 'data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E', color },
  chat: { image: 'data:image/png;base64,aGVsbG8=', color },
})

test('local label overrides restore the preceding app and do not retain caller mutation', () => {
  const changes = [],
    first = {},
    second = {},
    input = style('#ffffff')
  const state = createLocalLabelStyleState(value => changes.push(value))
  state.set(first, input)
  input.chat.color = '#000000'
  assert.equal(state.value.chat.color, '#ffffff')
  state.set(second, style('#999999'))
  state.remove(first)
  assert.equal(state.value.chat.color, '#999999')
  state.set(first, style('#eeeeee'))
  state.set(first, null)
  assert.equal(state.value.chat.color, '#999999')
  state.remove(second)
  assert.equal(state.value, null)
  assert.equal(changes.length, 6)
})

test('malformed image and CSS inputs cannot replace an active style', () => {
  const state = createLocalLabelStyleState(() => {}),
    owner = {}
  state.set(owner, style('#ffffff'))
  for (const input of [
    undefined,
    {},
    { ...style('#ffffff'), chat: { image: 'javascript:alert(1)', color: '#ffffff' } },
    style('url(https://example.test/)'),
    { ...style('#ffffff'), nameTag: { image: 'data:image/png;base64,' + 'x'.repeat(200001), color: '#ffffff' } },
  ]) {
    assert.throws(() => state.set(owner, input))
    assert.equal(state.value.chat.color, '#ffffff')
  }
  assert.equal(normalizeLocalLabelStyle(null), null)
})

test('only messages with the actual local player ID receive the local chat frame', () => {
  const input = normalizeLocalLabelStyle(style('#ffffff'))
  assert.equal(localMessageFrame(input, { from: 'Me', fromId: 'other' }, 'local'), null)
  assert.equal(localMessageFrame(input, { body: 'system' }, 'local'), null)
  assert.equal(localMessageFrame(input, { fromId: 'local' }, 'local'), input.chat)
  assert.equal(localMessageFrame(input, { fromId: null }, null), null)
})

test('undecodable artwork cannot remove active labels or publish a replacement style', () => {
  const node = (type, data = {}) => ({
    type,
    ...data,
    position: { y: 0 },
    children: [],
    add(child) {
      this.children.push(child)
    },
    remove(child) {
      this.children = this.children.filter(value => value !== child)
    },
  })
  const player = { aura: node('group'), nametag: { position: { y: 1.3 } }, data: { name: 'Test' } }
  let labels,
    changes = 0
  const state = createLocalLabelStyleState(value => {
    changes++
    labels?.destroy()
    labels = value ? createPlayerLabelNodes(node, player, value) : null
  })
  const owner = {}
  state.set(owner, style('#ffffff'))
  const current = state.value,
    attached = [...player.aura.children]
  for (const section of ['nameTag', 'chat']) {
    for (const key of ['image', 'compactImage', 'compactLeftImage', 'compactRightImage']) {
      for (const image of [
        'data:image/png;base64,!!!',
        'data:image/png;BASE64,A',
        'data:image/svg+xml;charset=utf-8,%ZZ',
        'data:image/png;base64,',
      ]) {
        const input = style('#ffffff')
        input[section][key] = image
        assert.throws(() => state.set(owner, input))
        assert.equal(state.value, current)
        assert.equal(changes, 1)
        assert.deepEqual(player.aura.children, attached)
      }
    }
  }
  state.set(owner, null)
  assert.deepEqual(player.aura.children, [])
})

test('native labels follow the avatar head, retain identity and cleanly remove both nodes', () => {
  const node = (type, data = {}) => ({
    type,
    ...data,
    position: { y: 0 },
    children: [],
    add(n) {
      this.children.push(n)
    },
    remove(n) {
      this.children = this.children.filter(c => c !== n)
    },
  })
  const player = { aura: node('group'), nametag: { position: { y: 1.3 } }, data: { name: 'Anonymous' } }
  const labels = createPlayerLabelNodes(node, player, normalizeLocalLabelStyle(style('#ffffff')))
  assert.match(labels.name.children[0].src, /^blob:/)
  assert.match(labels.speech.children[0].children[0].src, /^blob:/)
  assert.equal(player.aura.children.length, 2)
  assert.equal(labels.speech.active, false)
  player.nametag.position.y = 2.2
  labels.update()
  assert.ok(labels.name.position.y > 2.2)
  const text = labels.name.children[1].children[0]
  player.data.name = 'A'.repeat(70)
  labels.update()
  assert.equal(Array.from(text.value).length, 24)
  assert.equal(player.data.name.length, 70)
  labels.say('x'.repeat(200))
  assert.equal(labels.speech.active, true)
  assert.equal(labels.speech.children[0].children[1].value.length, 200)
  labels.destroy()
  assert.deepEqual(player.aura.children, [])
})

test('compact name artwork uses a wider name field and hysteresis while zooming', () => {
  const frame = style('#ffffff')
  frame.nameTag.compactImage = 'data:image/svg+xml;charset=utf-8,%3Csvg%20width%3D%221%22%2F%3E'
  const node = (type, data = {}) => ({
    type,
    ...data,
    position: { x: 0, y: 0, z: 0 },
    children: [],
    add(child) {
      this.children.push(child)
    },
    remove(child) {
      this.children = this.children.filter(c => c !== child)
    },
  })
  const elements = new Array(16).fill(0)
  const settings = Object.assign(new EventEmitter(), { playerNametagScale: 1 })
  const actor = {
    aura: node('group'),
    world: { settings, camera: { matrixWorld: { elements } } },
    nametag: { position: { y: 0 } },
    data: { name: 'MisoAtTheMoonMarket' },
  }
  const labels = createPlayerLabelNodes(node, actor, normalizeLocalLabelStyle(frame))
  const [art, holder] = labels.name.children
  const original = art.src
  elements[14] = 5
  labels.updateDistance()
  assert.notEqual(art.src, original)
  assert.equal(holder.left, 73)
  assert.equal(holder.width, 228)
  elements[14] = 2.7
  labels.updateDistance()
  assert.equal(holder.width, 228)
  elements[14] = 2.1
  labels.updateDistance()
  assert.equal(art.src, original)
  assert.equal(holder.width, 186)
  assert.equal(holder.children[0].value, actor.data.name)
  elements[14] = 2.3
  settings.playerNametagScale = 0.75
  settings.emit('change', { playerNametagScale: { prev: 1, value: 0.75 } })
  assert.equal(labels.name.scaler[2], 0.6 * 0.75)
  assert.deepEqual(labels.speech.scaler, [3, 30])
  labels.updateDistance()
  assert.equal(holder.width, 228)
  labels.destroy()
  assert.equal(settings.listenerCount('change'), 0)
})
