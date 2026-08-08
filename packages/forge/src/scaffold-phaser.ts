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
 * Phaser scaffolds.
 *
 * Where three.js hands you a renderer and expects you to build the game, Phaser
 * hands you a game and expects you to fill it in — a scene lifecycle, an input
 * manager, and arcade physics that already knows what a floor is. So these
 * templates lean on it rather than around it: the platformer's gravity, its
 * collisions and its goal are three lines of Phaser each, and what is left in
 * the file is the part that is actually about this game.
 *
 * Two things are written the hard way on purpose.
 *
 * Keys are bound explicitly to both WASD and the arrows rather than taken from
 * `createCursorKeys()`, because half the people who press Play will reach for
 * one set and half for the other, and a scaffold that only answers to one of
 * them reads as broken.
 *
 * Coyote time and the jump buffer are hand-rolled — Phaser has no opinion about
 * them — because without both, a player doing it right still misses the jump and
 * blames themselves. It is the same code as the Godot platformer next door, and
 * it is deliberate that the two feel identical: the engine is a choice about
 * distribution and tooling, not about how a jump should feel.
 */

const VIEW = { width: 960, height: 540 }

/** The palette, shared with the Godot and three.js scaffolds. */
const palette = `/** Shared colours, so the three engines' scaffolds read as siblings. */
export const PLAYER = 0xe8b54a
export const SOLID = 0x2c3039
export const GOAL = 0x4ade80
export const PICKUP = 0x4cb8e8
export const SKY = 0x0b0c0f
export const INK = '#e9e4d9'

/** The one text style in the game, so the HUD is consistent by construction. */
export const HUD_STYLE = {
	fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
	fontSize: '16px',
	color: INK,
} as const
`

/**
 * Both key sets, bound once.
 *
 * Shared rather than repeated because every template needs it and getting it
 * wrong is invisible until someone with different habits tries to play.
 */
const input = `import Phaser from 'phaser'

export interface Keys {
	left: Phaser.Input.Keyboard.Key[]
	right: Phaser.Input.Keyboard.Key[]
	up: Phaser.Input.Keyboard.Key[]
	down: Phaser.Input.Keyboard.Key[]
	jump: Phaser.Input.Keyboard.Key[]
}

/** WASD and the arrows, always both. */
export function bindKeys(scene: Phaser.Scene): Keys {
	const kb = scene.input.keyboard
	if (!kb) throw new Error('no keyboard input on this scene')
	const key = (name: string): Phaser.Input.Keyboard.Key => kb.addKey(name)
	return {
		left: [key('A'), key('LEFT')],
		right: [key('D'), key('RIGHT')],
		up: [key('W'), key('UP')],
		down: [key('S'), key('DOWN')],
		jump: [key('SPACE'), key('W'), key('UP')],
	}
}

export const held = (keys: Phaser.Input.Keyboard.Key[]): boolean =>
	keys.some((k) => k.isDown)
`

/**
 * Every template's `new Phaser.Game(...)`, which differs only in gravity.
 *
 * `gravityY: 0` is not "no physics" — the top-down template still wants arcade
 * bodies for its walls and its overlaps, it just does not want them to fall.
 * `null` is no physics at all.
 */
const gameConfig = (gravityY: number | null): string => `import Phaser from 'phaser'
import { Main } from './scene.js'
import { SKY } from './palette.js'

/**
 * The game itself.
 *
 * \`Scale.FIT\` with \`CENTER_BOTH\` means the canvas keeps its ${VIEW.width}x${VIEW.height} shape
 * whatever window it lands in — the studio's panel, a phone, a real browser at
 * full screen — and letterboxes rather than distorting. Starframe frames the
 * panel to the same aspect (it reads it from package.json), so in practice
 * there are no bars at all.
 */
new Phaser.Game({
	type: Phaser.AUTO,
	width: ${VIEW.width},
	height: ${VIEW.height},
	backgroundColor: SKY,
	parent: 'game',
	scale: {
		mode: Phaser.Scale.FIT,
		autoCenter: Phaser.Scale.CENTER_BOTH,
	},
${gravityY === null ? '' : `	physics: {
		default: 'arcade',
		arcade: {
			gravity: { x: 0, y: ${gravityY} },
			debug: false,
		},
	},
`}	scene: [Main],
})
`

// ---------------------------------------------------------------------------
// phaser-blank
// ---------------------------------------------------------------------------

const PHASER_BLANK: GameTemplate = {
  key: 'phaser-blank',
  label: 'Blank',
  engine: 'phaser',
  description: 'An empty Phaser scene that runs. One scene, one object, nothing assumed.',
  graphTemplate: 'blank',
  firstFrame: 'A gold square turning and bobbing in the middle of a dark canvas.',
  files: {
    'package.json': webPackageJson('phaser', 'phaser', VIEW.width, VIEW.height),
    'tsconfig.json': webTsconfig,
    '.gitignore': webGitignore,
    'README.md': webReadme('Phaser', 'src/main.ts'),
    'public/index.html': webIndexHtml(''),
    'public/style.css': webStyleCss,
    'src/palette.ts': palette,
    // No physics: there is nothing here to fall, and an arcade world nobody
    // uses is one more thing to explain.
    'src/main.ts': gameConfig(null),
    'src/scene.ts': `import Phaser from 'phaser'
import { HUD_STYLE, PLAYER } from './palette.js'

/**
 * The whole game, for now.
 *
 * Ask the agent in the chat panel for something concrete — "make it follow the
 * mouse", "add a player I can move with WASD", "spawn ten of them" — and watch
 * this file change.
 */
export class Main extends Phaser.Scene {
	private block!: Phaser.GameObjects.Rectangle

	constructor() {
		super('main')
	}

	create(): void {
		this.add.text(24, 20, 'it runs', HUD_STYLE)
		this.block = this.add.rectangle(
			this.scale.width / 2,
			this.scale.height / 2,
			90,
			90,
			PLAYER,
		)
	}

	update(time: number): void {
		this.block.rotation = time / 1400
		this.block.y = this.scale.height / 2 + Math.sin(time / 500) * 26
	}
}
`,
  },
}

// ---------------------------------------------------------------------------
// phaser-platformer
// ---------------------------------------------------------------------------

const PHASER_PLATFORMER: GameTemplate = {
  key: 'phaser-platformer',
  label: 'Side-on platformer',
  engine: 'phaser',
  description:
    'Gravity, a jump with coyote time, four ledges and a goal. The shape a precision platformer starts as.',
  graphTemplate: 'platformer',
  firstFrame: 'A gold square you move with A/D and jump with Space, on four ledges.',
  files: {
    'package.json': webPackageJson('phaser', 'phaser', VIEW.width, VIEW.height),
    'tsconfig.json': webTsconfig,
    '.gitignore': webGitignore,
    'README.md': webReadme('Phaser', 'src/main.ts'),
    'public/index.html': webIndexHtml(''),
    'public/style.css': webStyleCss,
    'src/palette.ts': palette,
    'src/input.ts': input,
    'src/main.ts': gameConfig(1200),
    'src/scene.ts': `import Phaser from 'phaser'
import { bindKeys, held, type Keys } from './input.js'
import { GOAL, HUD_STYLE, PLAYER, SOLID } from './palette.js'

/**
 * The level, as one list of ledges.
 *
 * Each entry is [x, y, width, height] in pixels, measured from the top left.
 * Adding a platform is adding a row — which is exactly the kind of change that
 * is safe to ask an agent for and easy to read in a diff.
 */
const PLATFORMS: ReadonlyArray<readonly [number, number, number, number]> = [
	[0, 480, 960, 60],
	[240, 375, 210, 24],
	[540, 270, 210, 24],
	[750, 195, 180, 24],
]

/** Where the goal sits, as [x, y]. */
const GOAL_AT: readonly [number, number] = [840, 165]

const SPEED = 300
const JUMP_VELOCITY = -570
/** Falling faster than you rise makes the arc read as weight rather than float. */
const FALL_MULTIPLIER = 1.35
const COYOTE_TIME = 100
const JUMP_BUFFER = 120

export class Main extends Phaser.Scene {
	private player!: Phaser.GameObjects.Rectangle
	private body!: Phaser.Physics.Arcade.Body
	private keys!: Keys
	private status!: Phaser.GameObjects.Text

	/** Milliseconds of jump forgiveness still owed. See the note in the header. */
	private coyote = 0
	private buffered = 0
	private wasJumpDown = false

	constructor() {
		super('main')
	}

	create(): void {
		this.keys = bindKeys(this)
		this.status = this.add.text(24, 20, 'A / D to move, Space to jump', HUD_STYLE)

		const solids: Phaser.GameObjects.Rectangle[] = []
		for (const [x, y, w, h] of PLATFORMS) {
			const ledge = this.add.rectangle(x + w / 2, y + h / 2, w, h, SOLID)
			this.physics.add.existing(ledge, true)
			solids.push(ledge)
		}

		this.player = this.add.rectangle(90, 400, 26, 38, PLAYER)
		this.physics.add.existing(this.player)
		this.body = this.player.body as Phaser.Physics.Arcade.Body
		this.body.setCollideWorldBounds(true)
		this.physics.add.collider(this.player, solids)

		const goal = this.add.rectangle(GOAL_AT[0], GOAL_AT[1], 30, 30, GOAL)
		this.physics.add.existing(goal, true)
		this.physics.add.overlap(this.player, goal, () => {
			this.status.setText('you made it')
		})
	}

	update(_time: number, delta: number): void {
		if (this.body.blocked.down || this.body.touching.down) {
			this.coyote = COYOTE_TIME
		} else {
			this.coyote = Math.max(this.coyote - delta, 0)
			// Applied on top of the world's gravity, only while falling.
			if (this.body.velocity.y > 0) {
				this.body.velocity.y += this.body.gravity.y * (FALL_MULTIPLIER - 1) * (delta / 1000)
			}
		}

		// Edge-triggered: holding the key must not re-arm the buffer every frame,
		// or a held jump would fire again the instant you land.
		const jumpDown = held(this.keys.jump)
		if (jumpDown && !this.wasJumpDown) this.buffered = JUMP_BUFFER
		else this.buffered = Math.max(this.buffered - delta, 0)
		this.wasJumpDown = jumpDown

		if (this.buffered > 0 && this.coyote > 0) {
			this.body.setVelocityY(JUMP_VELOCITY)
			this.buffered = 0
			this.coyote = 0
		}

		const dir = (held(this.keys.right) ? 1 : 0) - (held(this.keys.left) ? 1 : 0)
		this.body.setVelocityX(dir * SPEED)
	}
}
`,
  },
}

// ---------------------------------------------------------------------------
// phaser-topdown
// ---------------------------------------------------------------------------

const PHASER_TOPDOWN: GameTemplate = {
  key: 'phaser-topdown',
  label: 'Top-down explorer',
  engine: 'phaser',
  description:
    'A room you walk around with WASD, walls that stop you, and five things to collect. The shape an RPG starts as.',
  graphTemplate: 'rpg-world',
  firstFrame: 'A gold square you move with WASD, five walls, and a 0 / 5 counter.',
  files: {
    'package.json': webPackageJson('phaser', 'phaser', VIEW.width, VIEW.height),
    'tsconfig.json': webTsconfig,
    '.gitignore': webGitignore,
    'README.md': webReadme('Phaser', 'src/main.ts'),
    'public/index.html': webIndexHtml(''),
    'public/style.css': webStyleCss,
    'src/palette.ts': palette,
    'src/input.ts': input,
    'src/main.ts': gameConfig(0),
    'src/scene.ts': `import Phaser from 'phaser'
import { bindKeys, held, type Keys } from './input.js'
import { HUD_STYLE, PICKUP, PLAYER, SOLID } from './palette.js'

/**
 * The room, built from two lists.
 *
 * Everything it contains is one of the arrays below, so changing the room is
 * changing data — which is what makes it a safe thing to hand to an agent and a
 * readable thing to see in a diff.
 */

/** Walls, as [x, y, width, height] from the top left. */
const WALLS: ReadonlyArray<readonly [number, number, number, number]> = [
	[0, 0, 960, 24],
	[0, 516, 960, 24],
	[0, 0, 24, 540],
	[936, 0, 24, 540],
	[330, 180, 300, 24],
]

/** Where the collectables sit, as [x, y]. */
const PICKUPS: ReadonlyArray<readonly [number, number]> = [
	[120, 120],
	[840, 120],
	[120, 420],
	[840, 420],
	[480, 375],
]

const SPEED = 330

export class Main extends Phaser.Scene {
	private player!: Phaser.GameObjects.Rectangle
	private body!: Phaser.Physics.Arcade.Body
	private keys!: Keys
	private score!: Phaser.GameObjects.Text
	private collected = 0

	constructor() {
		super('main')
	}

	create(): void {
		this.keys = bindKeys(this)
		this.score = this.add.text(24, 20, \`0 / \${PICKUPS.length}\`, HUD_STYLE)

		const walls: Phaser.GameObjects.Rectangle[] = []
		for (const [x, y, w, h] of WALLS) {
			const wall = this.add.rectangle(x + w / 2, y + h / 2, w, h, SOLID)
			this.physics.add.existing(wall, true)
			walls.push(wall)
		}

		this.player = this.add.rectangle(480, 300, 30, 30, PLAYER)
		this.physics.add.existing(this.player)
		this.body = this.player.body as Phaser.Physics.Arcade.Body
		this.body.setCollideWorldBounds(true)
		this.physics.add.collider(this.player, walls)

		for (const [x, y] of PICKUPS) {
			const gem = this.add.rectangle(x, y, 20, 20, PICKUP)
			gem.setAngle(45)
			this.physics.add.existing(gem, true)
			// Bound to this gem, so it can remove itself without the scene keeping
			// a list of which one was which.
			this.physics.add.overlap(this.player, gem, () => this.take(gem))
		}
	}

	private take(gem: Phaser.GameObjects.Rectangle): void {
		if (!gem.active) return
		gem.destroy()
		this.collected += 1
		this.score.setText(
			this.collected === PICKUPS.length
				? \`all \${PICKUPS.length} found\`
				: \`\${this.collected} / \${PICKUPS.length}\`,
		)
	}

	update(): void {
		const x = (held(this.keys.right) ? 1 : 0) - (held(this.keys.left) ? 1 : 0)
		const y = (held(this.keys.down) ? 1 : 0) - (held(this.keys.up) ? 1 : 0)
		// Normalised, so moving diagonally is not 1.41x faster than moving straight.
		const move = new Phaser.Math.Vector2(x, y).normalize().scale(SPEED)
		this.body.setVelocity(move.x, move.y)
	}
}
`,
  },
}

export const PHASER_TEMPLATES: GameTemplate[] = [
  PHASER_BLANK,
  PHASER_PLATFORMER,
  PHASER_TOPDOWN,
]
