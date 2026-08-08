import type { GameTemplate } from './template.js'
import {
  webGitignore,
  webIndexHtml,
  webPackageJson,
  webReadme,
  webStyleCss,
  webTsconfig,
} from './scaffold-web.js'

/**
 * three.js scaffolds.
 *
 * Same bar as the Godot ones: press Play and something moves. And the same
 * structural rule, which matters more here than anywhere — the world is DATA at
 * the top of a file, not geometry buried in a loop. "Add three more blocks" and
 * "move the goal" should be a row in an array, because that is the difference
 * between a diff you can read and a diff you have to reverse-engineer.
 *
 * three.js is not a game engine and the scaffold does not pretend otherwise:
 * there is no scene graph editor, no physics, no asset pipeline. What there is,
 * is a render loop, a camera, and about a hundred lines of movement code that
 * you own. For a lot of games that is the right amount of machinery, and for the
 * rest there is Godot in the same picker.
 */

const VIEW = { width: 960, height: 540 }

/** Shared by both templates — the bit that is "a three.js app" rather than "a game". */
const bootstrap = `import * as THREE from 'three'

/**
 * Renderer, camera, and the two lights that make a solid colour read as a solid.
 *
 * Kept apart from the game so that main.ts can be about the game. Nothing here
 * is precious — swap the lights, change the fog, add a tone mapping pass.
 */

export interface Stage {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  renderer: THREE.WebGLRenderer
}

export const SKY = 0x0b0c0f

export function createStage(): Stage {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(SKY)
  // Fog does the work a skybox would, for free: it stops the ground plane
  // ending in a hard line at the horizon.
  scene.fog = new THREE.Fog(SKY, 18, 46)

  const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.1, 120)

  const renderer = new THREE.WebGLRenderer({ antialias: true })
  // Capped at 2: a 3x display renders nine times the pixels for a difference
  // nobody can see, and it is the most common reason a simple scene runs at 30.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  document.getElementById('game')?.appendChild(renderer.domElement)

  scene.add(new THREE.HemisphereLight(0xbfd0ff, 0x14161c, 1.15))
  const key = new THREE.DirectionalLight(0xfff2dd, 1.7)
  key.position.set(6, 10, 4)
  scene.add(key)

  const resize = (): void => {
    const w = window.innerWidth
    const h = window.innerHeight
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  resize()

  return { scene, camera, renderer }
}
`

// ---------------------------------------------------------------------------
// three-blank
// ---------------------------------------------------------------------------

const THREE_BLANK: GameTemplate = {
  key: 'three-blank',
  label: 'Blank',
  engine: 'three',
  description:
    'An empty three.js scene that runs. A camera, two lights, a grid and one solid object turning.',
  graphTemplate: 'blank',
  firstFrame: 'A gold cube turning above a grid, lit from the top left.',
  files: {
    'package.json': webPackageJson('three', 'three', VIEW.width, VIEW.height),
    'tsconfig.json': webTsconfig,
    '.gitignore': webGitignore,
    'README.md': webReadme('three.js', 'src/main.ts'),
    'public/index.html': webIndexHtml('    <div id="hud">it runs</div>'),
    'public/style.css': webStyleCss,
    'src/stage.ts': bootstrap,
    'src/main.ts': `import * as THREE from 'three'
import { createStage } from './stage.js'

/**
 * The whole game, for now.
 *
 * Ask the agent in the chat panel for something concrete — "make it a
 * dodecahedron", "add three more cubes orbiting this one", "let me move it with
 * WASD" — and watch this file change.
 */

const { scene, camera, renderer } = createStage()

camera.position.set(0, 3.4, 7)
camera.lookAt(0, 0.9, 0)

const grid = new THREE.GridHelper(40, 40, 0x30343d, 0x1c1f26)
scene.add(grid)

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1.6, 1.6, 1.6),
  new THREE.MeshStandardMaterial({ color: 0xe8b54a, roughness: 0.4, metalness: 0.05 }),
)
cube.position.y = 1.1
scene.add(cube)

// setAnimationLoop rather than requestAnimationFrame: it is the one that also
// works in WebXR, and it stops cleanly when the tab is hidden.
renderer.setAnimationLoop((ms: number) => {
	const t = ms / 1000
	cube.rotation.x = t * 0.35
	cube.rotation.y = t * 0.6
	cube.position.y = 1.1 + Math.sin(t * 1.7) * 0.14
	renderer.render(scene, camera)
})
`,
  },
}

// ---------------------------------------------------------------------------
// three-explorer
// ---------------------------------------------------------------------------

const THREE_EXPLORER: GameTemplate = {
  key: 'three-explorer',
  label: '3D explorer',
  engine: 'three',
  description:
    'A ground plane you walk with WASD, blocks that stop you, and five things to collect. The shape a 3D game starts as.',
  graphTemplate: 'rpg-world',
  firstFrame: 'A gold block you drive with WASD between grey pillars, and a 0 / 5 counter.',
  files: {
    'package.json': webPackageJson('three', 'three', VIEW.width, VIEW.height),
    'tsconfig.json': webTsconfig,
    '.gitignore': webGitignore,
    'README.md': webReadme('three.js', 'src/main.ts'),
    'public/index.html': webIndexHtml('    <div id="hud">0 / 5</div>'),
    'public/style.css': webStyleCss,
    'src/stage.ts': bootstrap,
    'src/world.ts': `import * as THREE from 'three'

/**
 * The level, as two lists.
 *
 * Everything the world contains is one of the arrays below, so changing the
 * world is changing data. That is what makes it a safe thing to hand to an agent
 * and a readable thing to see in a diff — "add a pillar in the north-east" is
 * one row, not a paragraph of geometry.
 */

/** Blocks you cannot walk through, as [x, z, width, depth]. */
export const BLOCKS: ReadonlyArray<readonly [number, number, number, number]> = [
	[-6, -4, 2, 2],
	[6, -4, 2, 2],
	[0, -9, 8, 1.5],
	[-8, 5, 1.5, 6],
	[7, 6, 3, 3],
]

/** Where the collectables float, as [x, z]. */
export const PICKUPS: ReadonlyArray<readonly [number, number]> = [
	[-10, -10],
	[10, -10],
	[-10, 9],
	[10, 9],
	[0, 0],
]

/** Half-width of the walkable ground. The player is clamped to it. */
export const GROUND = 15

const GROUND_COLOR = 0x14161c
const BLOCK_COLOR = 0x2c3039
const PICKUP_COLOR = 0x4cb8e8

export interface Box {
	x: number
	z: number
	w: number
	d: number
}

export interface World {
	blocks: Box[]
	pickups: THREE.Mesh[]
}

export function buildWorld(scene: THREE.Scene): World {
	const ground = new THREE.Mesh(
		new THREE.PlaneGeometry(GROUND * 2, GROUND * 2),
		new THREE.MeshStandardMaterial({ color: GROUND_COLOR, roughness: 0.95 }),
	)
	ground.rotation.x = -Math.PI / 2
	scene.add(ground)

	const grid = new THREE.GridHelper(GROUND * 2, GROUND * 2, 0x30343d, 0x1f232a)
	grid.position.y = 0.01
	scene.add(grid)

	const blockMaterial = new THREE.MeshStandardMaterial({ color: BLOCK_COLOR, roughness: 0.7 })
	const blocks: Box[] = []
	for (const [x, z, w, d] of BLOCKS) {
		const height = 1.6
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, height, d), blockMaterial)
		mesh.position.set(x, height / 2, z)
		scene.add(mesh)
		blocks.push({ x, z, w, d })
	}

	const pickupGeometry = new THREE.OctahedronGeometry(0.42)
	const pickups: THREE.Mesh[] = []
	for (const [x, z] of PICKUPS) {
		const mesh = new THREE.Mesh(
			pickupGeometry,
			// One material each, so a collected one can fade without fading the rest.
			new THREE.MeshStandardMaterial({ color: PICKUP_COLOR, roughness: 0.25, metalness: 0.3 }),
		)
		mesh.position.set(x, 0.9, z)
		scene.add(mesh)
		pickups.push(mesh)
	}

	return { blocks, pickups }
}
`,
    'src/player.ts': `import * as THREE from 'three'
import { GROUND, type Box } from './world.js'

/**
 * Movement, and the collision that makes the blocks mean something.
 *
 * Keys are read straight off the keyboard rather than through any mapping
 * layer, so WASD and the arrow keys both work the moment this project is
 * created — there is nothing to configure before it plays.
 */

const SPEED = 7.5
/** How quickly the block reaches full speed. Lower feels heavier. */
const ACCEL = 9
const RADIUS = 0.5

const pressed = new Set<string>()
window.addEventListener('keydown', (e) => {
	pressed.add(e.code)
	// Otherwise the arrow keys scroll the page behind the canvas.
	if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault()
})
window.addEventListener('keyup', (e) => pressed.delete(e.code))
// A window that loses focus mid-stride would otherwise keep the key held down.
window.addEventListener('blur', () => pressed.clear())

const axis = (neg: string[], pos: string[]): number =>
	(pos.some((k) => pressed.has(k)) ? 1 : 0) - (neg.some((k) => pressed.has(k)) ? 1 : 0)

export function createPlayer(scene: THREE.Scene): THREE.Mesh {
	const mesh = new THREE.Mesh(
		new THREE.BoxGeometry(0.9, 1.1, 0.9),
		new THREE.MeshStandardMaterial({ color: 0xe8b54a, roughness: 0.4 }),
	)
	mesh.position.set(0, 0.55, 8)
	scene.add(mesh)
	return mesh
}

const velocity = new THREE.Vector3()

export function movePlayer(player: THREE.Mesh, blocks: Box[], dt: number): void {
	const wanted = new THREE.Vector3(
		axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']),
		0,
		axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']),
	)
	// Normalised, so moving diagonally is not 1.41x faster than moving straight.
	if (wanted.lengthSq() > 0) wanted.normalize()
	wanted.multiplyScalar(SPEED)

	velocity.lerp(wanted, Math.min(1, ACCEL * dt))
	player.position.x += velocity.x * dt
	player.position.z += velocity.z * dt

	for (const b of blocks) pushOut(player.position, b)

	const edge = GROUND - RADIUS
	player.position.x = Math.max(-edge, Math.min(edge, player.position.x))
	player.position.z = Math.max(-edge, Math.min(edge, player.position.z))

	// Lean into the direction of travel. Costs three lines and is most of the
	// difference between "a box moving" and "something being driven".
	if (velocity.lengthSq() > 0.01) {
		player.rotation.y = Math.atan2(velocity.x, velocity.z)
	}
}

/**
 * Push a circle out of a box along whichever edge it is least far past.
 *
 * Not a physics engine — but it never lets you through a wall, never jitters in
 * a corner, and fits on a screen, which is the right trade for a scaffold.
 */
function pushOut(p: THREE.Vector3, b: Box): void {
	const minX = b.x - b.w / 2 - RADIUS
	const maxX = b.x + b.w / 2 + RADIUS
	const minZ = b.z - b.d / 2 - RADIUS
	const maxZ = b.z + b.d / 2 + RADIUS
	if (p.x <= minX || p.x >= maxX || p.z <= minZ || p.z >= maxZ) return

	const left = p.x - minX
	const right = maxX - p.x
	const near = p.z - minZ
	const far = maxZ - p.z
	const least = Math.min(left, right, near, far)

	if (least === left) p.x = minX
	else if (least === right) p.x = maxX
	else if (least === near) p.z = minZ
	else p.z = maxZ
}
`,
    'src/main.ts': `import * as THREE from 'three'
import { createStage } from './stage.js'
import { createPlayer, movePlayer } from './player.js'
import { buildWorld } from './world.js'

/**
 * Wiring, and nothing else.
 *
 * The world is in world.ts, the movement is in player.ts, and this file's whole
 * job is to run them in order once a frame. Ask the agent for something
 * concrete — "add three more pickups", "make the camera closer", "make the
 * blocks taller" — and it will change one of the other two.
 */

const { scene, camera, renderer } = createStage()
const world = buildWorld(scene)
const player = createPlayer(scene)

const hud = document.getElementById('hud')
let collected = 0

/** Where the camera sits relative to the player. */
const CAMERA_OFFSET = new THREE.Vector3(0, 9, 11)
const lookAt = new THREE.Vector3()

// Placed before the first frame, not lerped into place from the origin —
// otherwise the game opens with a second of camera swooping in that nobody
// asked for and every screenshot catches halfway through.
camera.position.copy(player.position).add(CAMERA_OFFSET)
lookAt.copy(player.position)
camera.lookAt(lookAt)

let previous = 0

renderer.setAnimationLoop((ms: number) => {
	// Clamped: a tab left in the background hands back a delta of several
	// seconds, and every moving thing teleports on the frame you come back.
	const dt = Math.min((ms - previous) / 1000, 0.05)
	previous = ms

	movePlayer(player, world.blocks, dt)

	for (const pickup of world.pickups) {
		if (!pickup.visible) continue
		pickup.rotation.y += dt * 1.6
		pickup.position.y = 0.9 + Math.sin(ms / 400 + pickup.position.x) * 0.12
		if (pickup.position.distanceTo(player.position) < 1.1) {
			pickup.visible = false
			collected += 1
			if (hud) {
				hud.textContent =
					collected === world.pickups.length
						? \`all \${collected} found\`
						: \`\${collected} / \${world.pickups.length}\`
			}
		}
	}

	// Smoothed, so the camera trails the player rather than being welded to it.
	camera.position.lerp(player.position.clone().add(CAMERA_OFFSET), Math.min(1, dt * 4))
	lookAt.lerp(player.position, Math.min(1, dt * 6))
	camera.lookAt(lookAt)

	renderer.render(scene, camera)
})
`,
  },
}

export const THREE_TEMPLATES: GameTemplate[] = [THREE_BLANK, THREE_EXPLORER]
