import { PHASER_TEMPLATES } from './scaffold-phaser.js'
import { THREE_TEMPLATES } from './scaffold-three.js'
import { NAME_TOKEN, type GameTemplate } from './template.js'

/**
 * Godot project scaffolds.
 *
 * These are the first thing anyone sees run, so the bar is not "a valid project"
 * — it is "press Play and something moves". Three constraints shape all of them:
 *
 * 1. `gl_compatibility`, never Forward+. Forward+ on the web needs WebGPU, which
 *    is still behind flags in most browsers. A Forward+ project *exports*
 *    perfectly happily and then loads to a black canvas, which is the single
 *    most expensive failure mode available here because it looks like a bug in
 *    the game rather than a setting in the project.
 * 2. No custom input map. Reading keys directly means WASD and the arrows both
 *    work the moment the scaffold lands, with no `[input]` block to hand-write
 *    and get subtly wrong.
 * 3. The scene holds structure; the script holds content. `main.gd` builds the
 *    walls and the pickups from arrays at the top of the file, because "add
 *    three more coins" should be a one-line edit an agent can make and a human
 *    can read in the diff.
 */

export type { GameTemplate } from './template.js'
const gitignore = `# Godot's import cache and editor state. Never committed; regenerated on open.
.godot/
# Starframe's build output.
.starframe/
# Exported builds.
build/
export.cfg
export_credentials.cfg
.DS_Store
`

/**
 * The Web export preset.
 *
 * `thread_support=false` is deliberate. Threads require the page to be
 * cross-origin isolated (COOP + COEP), which is a real thing to get right and a
 * worse thing to get wrong — the failure is a blank canvas with a console error
 * most people will never open. Single-threaded exports in 2.5 seconds and runs
 * in an iframe with no header choreography at all. Turn it on when a game needs
 * it, not before.
 */
const exportPresets = `[preset.0]

name="Web"
platform="Web"
runnable=true
advanced_options=false
dedicated_server=false
custom_features=""
export_filter="all_resources"
include_filter=""
exclude_filter=""
export_path=".starframe/web/index.html"
encryption_include_filters=""
encryption_exclude_filters=""
seed=0
encrypt_pck=false
encrypt_directory=false
script_export_mode=2

[preset.0.options]

custom_template/debug=""
custom_template/release=""
variant/extensions_support=false
variant/thread_support=false
vram_texture_compression/for_desktop=true
vram_texture_compression/for_mobile=false
html/export_icon=true
html/custom_html_shell=""
html/head_include=""
html/canvas_resize_policy=2
html/focus_canvas_on_start=true
html/experimental_virtual_keyboard=false
progressive_web_app/enabled=false
`

const projectGodot = (name: string, main: string, w: number, h: number, clear: string): string => `; Godot project settings.
;
; Written by Starframe when this game was created. Edit it freely — Starframe
; reads this file, it does not own it.

config_version=5

[application]

config/name="${name}"
run/main_scene="res://${main}"
config/features=PackedStringArray("4.4", "GL Compatibility")

[display]

window/size/viewport_width=${w}
window/size/viewport_height=${h}
window/stretch/mode="canvas_items"
window/stretch/aspect="expand"

[rendering]

renderer/rendering_method="gl_compatibility"
renderer/rendering_method.mobile="gl_compatibility"
environment/defaults/default_clear_color=Color(${clear}, 1)
`

// ---------------------------------------------------------------------------
// blank
// ---------------------------------------------------------------------------

const BLANK: GameTemplate = {
  key: 'blank',
  label: 'Blank',
  engine: 'godot',
  description: 'An empty Godot project that runs. One scene, one script, nothing assumed.',
  graphTemplate: 'blank',
  firstFrame: 'A dark screen with your game’s name on it.',
  files: {
    'project.godot': projectGodot(NAME_TOKEN, 'scenes/main.tscn', 640, 360, '0.05, 0.05, 0.05'),
    'export_presets.cfg': exportPresets,
    '.gitignore': gitignore,
    'scenes/main.tscn': `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://scripts/main.gd" id="1_main"]

[node name="Main" type="Node2D"]
script = ExtResource("1_main")

[node name="Hud" type="CanvasLayer" parent="."]

[node name="Title" type="Label" parent="Hud"]
offset_left = 24.0
offset_top = 24.0
offset_right = 616.0
offset_bottom = 60.0
text = "it runs"
`,
    'scripts/main.gd': `extends Node2D

## The whole game, for now.
##
## Ask the agent in the chat panel for something concrete — "make the label
## follow the mouse", "add a player I can move" — and watch this file change.

@onready var title: Label = $Hud/Title


func _ready() -> void:
	title.text = "it runs"
	print("Starframe: hello")
`,
  },
}

// ---------------------------------------------------------------------------
// topdown
// ---------------------------------------------------------------------------

const TOPDOWN: GameTemplate = {
  key: 'topdown',
  label: 'Top-down explorer',
  engine: 'godot',
  description:
    'A room you walk around with WASD, walls that stop you, and five things to collect. The shape an RPG starts as.',
  graphTemplate: 'rpg-world',
  firstFrame: 'A gold square you move with WASD, four walls, and a 0 / 5 counter.',
  files: {
    'project.godot': projectGodot(NAME_TOKEN, 'scenes/main.tscn', 640, 360, '0.07, 0.07, 0.08'),
    'export_presets.cfg': exportPresets,
    '.gitignore': gitignore,
    'scenes/main.tscn': `[gd_scene load_steps=4 format=3]

[ext_resource type="Script" path="res://scripts/main.gd" id="1_main"]
[ext_resource type="Script" path="res://scripts/player.gd" id="2_player"]

[sub_resource type="RectangleShape2D" id="shape_player"]
size = Vector2(22, 22)

[node name="Main" type="Node2D"]
script = ExtResource("1_main")

[node name="Level" type="Node2D" parent="."]

[node name="Pickups" type="Node2D" parent="."]

[node name="Player" type="CharacterBody2D" parent="."]
position = Vector2(320, 180)
script = ExtResource("2_player")

[node name="Body" type="Polygon2D" parent="Player"]
color = Color(0.91, 0.71, 0.29, 1)
polygon = PackedVector2Array(-11, -11, 11, -11, 11, 11, -11, 11)

[node name="Shape" type="CollisionShape2D" parent="Player"]
shape = SubResource("shape_player")

[node name="Camera2D" type="Camera2D" parent="Player"]
position_smoothing_enabled = true
position_smoothing_speed = 8.0

[node name="Hud" type="CanvasLayer" parent="."]

[node name="Score" type="Label" parent="Hud"]
offset_left = 24.0
offset_top = 20.0
offset_right = 616.0
offset_bottom = 56.0
text = "0 / 5"
`,
    'scripts/main.gd': `extends Node2D

## The level, built from two lists.
##
## Everything the room contains is one of the arrays below, so changing the room
## is changing data — which is what makes it a safe thing to hand to an agent and
## a readable thing to see in a diff.

## Walls, as [x, y, width, height] in pixels.
const WALLS: Array = [
	[0, 0, 640, 16],
	[0, 344, 640, 16],
	[0, 0, 16, 360],
	[624, 0, 16, 360],
	[220, 120, 200, 16],
]

## Where the collectables sit.
const PICKUPS: Array = [
	Vector2(80, 80),
	Vector2(560, 80),
	Vector2(80, 280),
	Vector2(560, 280),
	Vector2(320, 250),
]

const WALL_COLOR := Color(0.16, 0.16, 0.17)
const PICKUP_COLOR := Color(0.29, 0.72, 0.91)

var collected := 0

@onready var score: Label = $Hud/Score


func _ready() -> void:
	for w in WALLS:
		_add_wall(w[0], w[1], w[2], w[3])
	for p in PICKUPS:
		_add_pickup(p)
	_refresh()


func _add_wall(x: float, y: float, w: float, h: float) -> void:
	var body := StaticBody2D.new()
	body.position = Vector2(x + w * 0.5, y + h * 0.5)

	var shape := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = Vector2(w, h)
	shape.shape = rect
	body.add_child(shape)

	var art := Polygon2D.new()
	art.color = WALL_COLOR
	art.polygon = PackedVector2Array([
		Vector2(-w * 0.5, -h * 0.5),
		Vector2(w * 0.5, -h * 0.5),
		Vector2(w * 0.5, h * 0.5),
		Vector2(-w * 0.5, h * 0.5),
	])
	body.add_child(art)

	$Level.add_child(body)


func _add_pickup(at: Vector2) -> void:
	var area := Area2D.new()
	area.position = at

	var shape := CollisionShape2D.new()
	var circle := CircleShape2D.new()
	circle.radius = 9.0
	shape.shape = circle
	area.add_child(shape)

	var art := Polygon2D.new()
	art.color = PICKUP_COLOR
	art.polygon = PackedVector2Array([Vector2(0, -9), Vector2(9, 0), Vector2(0, 9), Vector2(-9, 0)])
	area.add_child(art)

	# Bound so the pickup can free itself without main needing to know which one
	# it was — one fewer piece of bookkeeping to get out of sync.
	area.body_entered.connect(func(body: Node2D) -> void: _take(area, body))
	$Pickups.add_child(area)


func _take(pickup: Area2D, body: Node2D) -> void:
	if not body is CharacterBody2D:
		return
	if not is_instance_valid(pickup):
		return
	collected += 1
	pickup.queue_free()
	_refresh()


func _refresh() -> void:
	score.text = "%d / %d" % [collected, PICKUPS.size()]
	if collected == PICKUPS.size():
		score.text = "all %d found" % PICKUPS.size()
`,
    'scripts/player.gd': `extends CharacterBody2D

## Eight-directional movement.
##
## Keys are read directly rather than through an input map, so WASD and the
## arrow keys both work the moment this project is created — there is no
## [input] block to write and nothing to configure before it plays.

const SPEED := 220.0
## How quickly the square reaches full speed. Lower feels heavier.
const ACCEL := 12.0


func _physics_process(delta: float) -> void:
	var dir := Vector2(
		Input.get_axis("ui_left", "ui_right"),
		Input.get_axis("ui_up", "ui_down")
	)

	if dir == Vector2.ZERO:
		dir.x = float(Input.is_key_pressed(KEY_D)) - float(Input.is_key_pressed(KEY_A))
		dir.y = float(Input.is_key_pressed(KEY_S)) - float(Input.is_key_pressed(KEY_W))

	# Normalised, so moving diagonally is not 1.41x faster than moving straight.
	velocity = velocity.lerp(dir.normalized() * SPEED, ACCEL * delta)
	move_and_slide()
`,
  },
}

// ---------------------------------------------------------------------------
// platformer
// ---------------------------------------------------------------------------

const PLATFORMER: GameTemplate = {
  key: 'platformer',
  label: 'Side-on platformer',
  engine: 'godot',
  description:
    'Gravity, a jump with coyote time, three platforms and a goal. The shape a precision platformer starts as.',
  graphTemplate: 'platformer',
  firstFrame: 'A gold square you move with A/D and jump with Space, on three ledges.',
  files: {
    'project.godot': projectGodot(NAME_TOKEN, 'scenes/main.tscn', 640, 360, '0.06, 0.07, 0.09'),
    'export_presets.cfg': exportPresets,
    '.gitignore': gitignore,
    'scenes/main.tscn': `[gd_scene load_steps=4 format=3]

[ext_resource type="Script" path="res://scripts/main.gd" id="1_main"]
[ext_resource type="Script" path="res://scripts/player.gd" id="2_player"]

[sub_resource type="RectangleShape2D" id="shape_player"]
size = Vector2(20, 28)

[node name="Main" type="Node2D"]
script = ExtResource("1_main")

[node name="Level" type="Node2D" parent="."]

[node name="Goal" type="Area2D" parent="."]
position = Vector2(560, 110)

[node name="GoalArt" type="Polygon2D" parent="Goal"]
color = Color(0.29, 0.87, 0.5, 1)
polygon = PackedVector2Array(-12, -12, 12, -12, 12, 12, -12, 12)

[node name="Player" type="CharacterBody2D" parent="."]
position = Vector2(80, 240)
script = ExtResource("2_player")

[node name="Body" type="Polygon2D" parent="Player"]
color = Color(0.91, 0.71, 0.29, 1)
polygon = PackedVector2Array(-10, -14, 10, -14, 10, 14, -10, 14)

[node name="Shape" type="CollisionShape2D" parent="Player"]
shape = SubResource("shape_player")

[node name="Hud" type="CanvasLayer" parent="."]

[node name="Status" type="Label" parent="Hud"]
offset_left = 24.0
offset_top = 20.0
offset_right = 616.0
offset_bottom = 56.0
text = "A / D to move, Space to jump"
`,
    'scripts/main.gd': `extends Node2D

## The level, as one list of ledges.
##
## Each entry is [x, y, width, height] in pixels. Adding a platform is adding a
## row — which is exactly the kind of change that is safe to ask an agent for.

const PLATFORMS: Array = [
	[0, 320, 640, 40],
	[160, 250, 140, 16],
	[360, 180, 140, 16],
	[500, 130, 120, 16],
]

const PLATFORM_COLOR := Color(0.16, 0.17, 0.19)

@onready var status: Label = $Hud/Status


func _ready() -> void:
	for p in PLATFORMS:
		_add_platform(p[0], p[1], p[2], p[3])

	var goal: Area2D = $Goal
	var shape := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = Vector2(24, 24)
	shape.shape = rect
	goal.add_child(shape)
	goal.body_entered.connect(_on_goal)


func _add_platform(x: float, y: float, w: float, h: float) -> void:
	var body := StaticBody2D.new()
	body.position = Vector2(x + w * 0.5, y + h * 0.5)

	var shape := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = Vector2(w, h)
	shape.shape = rect
	body.add_child(shape)

	var art := Polygon2D.new()
	art.color = PLATFORM_COLOR
	art.polygon = PackedVector2Array([
		Vector2(-w * 0.5, -h * 0.5),
		Vector2(w * 0.5, -h * 0.5),
		Vector2(w * 0.5, h * 0.5),
		Vector2(-w * 0.5, h * 0.5),
	])
	body.add_child(art)

	$Level.add_child(body)


func _on_goal(body: Node2D) -> void:
	if body is CharacterBody2D:
		status.text = "you made it"
`,
    'scripts/player.gd': `extends CharacterBody2D

## A platformer body with the two forgivenesses that make jumping feel fair.
##
## Coyote time: you may still jump for a moment after walking off a ledge.
## Jump buffer: a jump pressed just before landing fires on landing.
## Without both, a player who is doing it right still misses, and blames
## themselves. Tuning these two numbers is most of what "game feel" means here.

const SPEED := 200.0
const JUMP_VELOCITY := -380.0
const GRAVITY := 1100.0
## Falling faster than you rise makes the arc read as weight rather than float.
const FALL_MULTIPLIER := 1.35
const COYOTE_TIME := 0.10
const JUMP_BUFFER := 0.12

var _coyote := 0.0
var _buffered := 0.0


func _physics_process(delta: float) -> void:
	if is_on_floor():
		_coyote = COYOTE_TIME
	else:
		_coyote = maxf(_coyote - delta, 0.0)
		velocity.y += GRAVITY * delta * (FALL_MULTIPLIER if velocity.y > 0.0 else 1.0)

	if Input.is_action_just_pressed("ui_accept") or Input.is_key_pressed(KEY_SPACE):
		_buffered = JUMP_BUFFER
	else:
		_buffered = maxf(_buffered - delta, 0.0)

	if _buffered > 0.0 and _coyote > 0.0:
		velocity.y = JUMP_VELOCITY
		_buffered = 0.0
		_coyote = 0.0

	var dir := Input.get_axis("ui_left", "ui_right")
	if dir == 0.0:
		dir = float(Input.is_key_pressed(KEY_D)) - float(Input.is_key_pressed(KEY_A))

	velocity.x = dir * SPEED
	move_and_slide()
`,
  },
}

export const GAME_TEMPLATES: GameTemplate[] = [
  BLANK,
  TOPDOWN,
  PLATFORMER,
  ...THREE_TEMPLATES,
  ...PHASER_TEMPLATES,
]

/** The templates offered for one engine, in the order the picker shows them. */
export const templatesFor = (engine: string): GameTemplate[] =>
  GAME_TEMPLATES.filter((t) => t.engine === engine)

export const gameTemplate = (key: string): GameTemplate | undefined =>
  GAME_TEMPLATES.find((t) => t.key === key)
