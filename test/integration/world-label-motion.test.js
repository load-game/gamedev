import assert from 'node:assert/strict'
import { test, vi } from 'vite-plus/test'
import { Matrix4, Object3D, PerspectiveCamera, Vector3 } from 'three'
import { Node } from '../../packages/core/nodes/Node.js'
import { Stage } from '../../packages/core/systems/Stage.js'
import { ClientGraphics } from '../../packages/core/systems/ClientGraphics.js'

test('a world nametag renders at the current strafe position with the final camera and matching hit bounds', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ clearRect() {} }) }) })
  try {
    const { UI } = await import('../../packages/core/nodes/UI.js')
    const hot = new Set()
    const world = {
      network: { isServer: false },
      xr: { session: null },
      rig: new Object3D(),
      camera: new PerspectiveCamera(60, 800 / 600, 0.1, 100),
      setHot(node, active) {
        if (active) hot.add(node)
        else hot.delete(node)
      },
      setupMaterial() {},
    }
    world.rig.add(world.camera)
    world.stage = new Stage(world)
    const graphics = new ClientGraphics(world)
    world.graphics = graphics
    Object.assign(graphics, { width: 800, height: 600, worldToScreenFactor: (2 * Math.tan(Math.PI / 6)) / 600 })

    const anchor = new Node()
    anchor.position.y = 1.25
    world.rig.position.y = 1.55
    world.camera.position.z = 5
    world.rig.updateMatrixWorld()
    const label = new UI({ width: 320, height: 96, res: 2, size: 0.0032, billboard: 'full', scaler: [3, 24, 0.6] })
    label.position.y = 0.3
    anchor.add(label)
    anchor.activate({ world })
    const expected = new Matrix4()
    const position = new Vector3()
    const scale = new Vector3()
    const strafeSamples = [
      [0.1, 0.35, 8],
      [0.04, -0.15, 4],
    ]
    for (const [x, yaw, zoom] of strafeSamples) {
      // The avatar updates its head in lateUpdate; controls publish the camera in postLateUpdate.
      world.stage.postUpdate()
      anchor.position.set(x, 1.25, 0)
      for (const node of hot) node.lateUpdate?.(1 / 60)
      world.stage.postLateUpdate()
      world.rig.position.set(x, 1.55, 0)
      world.rig.rotation.y = yaw
      world.camera.position.z = zoom
      graphics.postLateUpdate()

      assert.equal(label.mesh.matrixWorld.elements[12], x, 'the drawn label must reach the head this frame')
      position.set(x, 1.55, 0)
      scale.setScalar((0.6 * graphics.worldToScreenFactor * zoom) / label.size)
      expected.compose(position, world.rig.quaternion, scale)
      for (let i = 0; i < 16; i++) {
        assert.ok(Math.abs(label.mesh.matrixWorld.elements[i] - expected.elements[i]) < 1e-6, `rendered matrix[${i}]`)
      }
      assert.deepEqual(label.matrixWorld.toArray(), new Matrix4().makeTranslation(x, 1.55, 0).toArray())
      // A centered billboard of width 320 at this constant screen scale occupies exactly 192 px.
      const bounds = label.getScreenBoundsFor(label)
      assert.ok(Math.abs(bounds.width - 192) < 1e-5)
      assert.ok(Math.abs(bounds.left + bounds.width / 2 - 400) < 1e-5)
    }
    anchor.deactivate()
    graphics.postLateUpdate()
  } finally {
    vi.unstubAllGlobals()
  }
})
