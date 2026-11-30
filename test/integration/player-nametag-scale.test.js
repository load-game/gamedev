import assert from 'node:assert/strict'
import { test, vi } from 'vite-plus/test'
import { Matrix4, Object3D } from 'three'
import { Settings } from '../../packages/core/systems/Settings.js'
import { Nametags } from '../../packages/core/systems/Nametags.js'
import { Nametag } from '../../packages/core/nodes/Nametag.js'

test('player nametag scale round-trips in snapshots and falls back for older worlds', () => {
  const settings = new Settings({})
  settings.set('playerNametagScale', 0.75)
  const replica = new Settings({})
  replica.deserialize(settings.serialize())
  assert.equal(replica.playerNametagScale, 0.75)
  for (const value of [undefined, null, 0, -1, Infinity, NaN, '0.75']) {
    replica.deserialize({ playerNametagScale: value })
    assert.equal(replica.playerNametagScale, 1)
    replica.set('playerNametagScale', 0.75)
    replica.set('playerNametagScale', value)
    assert.equal(replica.playerNametagScale, 1)
  }
})

test('a live change scales existing and newly mounted player names and preserves other tags and anchors', () => {
  const ctx = {
    clearRect() {},
    save() {},
    restore() {},
    strokeText() {},
    fillText() {},
    measureText: () => ({ width: 32 }),
  }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }), fonts: { load: async () => {} } })
  try {
    const world = { rig: new Object3D(), stage: { scene: new Object3D() }, on() {}, off() {} }
    world.settings = new Settings(world)
    world.nametags = new Nametags(world)
    world.nametags.start()
    function mount(label, player) {
      const tag = new Nametag({ label })
      tag.ctx = { world, entity: player ? { nametag: tag } : {} }
      tag.matrixWorld.makeTranslation(2, 3, 4)
      tag.mount()
      return tag
    }
    function check(tag, scale) {
      const actual = new Matrix4()
      world.nametags.mesh.getMatrixAt(tag.handle.idx, actual)
      assert.deepEqual(actual.toArray(), new Matrix4().makeScale(scale, scale, scale).setPosition(2, 3, 4).toArray())
    }
    const guest = mount('Guest', true)
    const npc = mount('Guide', false)
    check(guest, 1)
    world.settings.set('playerNametagScale', 0.75)
    world.settings.preFixedUpdate()
    check(guest, 0.75)
    check(npc, 1)
    const arrival = mount('Second guest', true)
    check(arrival, 0.75)
    guest.unmount()
    world.settings.deserialize({})
    check(arrival, 1)
    check(npc, 1)
    arrival.unmount()
    npc.unmount()
    world.nametags.destroy()
  } finally {
    vi.unstubAllGlobals()
  }
})
