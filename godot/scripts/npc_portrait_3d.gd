extends PanelContainer
## Живой 3D-портрет NPC для экрана диалога (Main.tscn, узел NpcPortrait).
## Внутри — SubViewport со своим миром: модель Detective (is_player=false),
## студийный свет, фон и пол. Эмоция с сервера (main.gd -> set_emotion)
## превращается в позу: руки A-pose, наклон/кивок головы, покачивание.

@export var npc_coat_color: Color = Color8(96, 104, 92)
@export var npc_hat_color: Color = Color8(70, 66, 60)
@export var camera_distance: float = 2.05
@export var camera_height: float = 1.55
@export var camera_fov: float = 40.0

const POSES: Dictionary = {
	# arm_z: развод рук A-pose, град; arm_x: взмах вперёд, рад;
	# head_down: наклон головы вниз, град; head_tilt: крен, град; bob_amp/bob_freq: покачивание.
	"neutral": {"arm_z": 32.0, "arm_x": 0.0, "head_down": 0.0, "head_tilt": 0.0, "bob_amp": 0.008, "bob_freq": 1.6},
	"nervous": {"arm_z": 42.0, "arm_x": 0.28, "head_down": 12.0, "head_tilt": 6.0, "bob_amp": 0.006, "bob_freq": 12.0},
	"angry": {"arm_z": 7.0, "arm_x": 0.52, "head_down": 13.0, "head_tilt": -4.0, "bob_amp": 0.012, "bob_freq": 2.2},
	"cooperative": {"arm_z": 22.0, "arm_x": 0.12, "head_down": -4.0, "head_tilt": -7.0, "bob_amp": 0.02, "bob_freq": 1.3},
}

var _emotion: String = "neutral"
var _time: float = 0.0
var _model: Node3D
var _shoulder_left: Node3D
var _shoulder_right: Node3D
var _head: Node3D
var _arm_z: float = 32.0
var _arm_x: float = 0.0
var _head_down: float = 0.0
var _head_tilt: float = 0.0


func set_emotion(emotion: String) -> void:
	if emotion in POSES:
		_emotion = emotion


func get_emotion() -> String:
	return _emotion


func _ready() -> void:
	for child: Node in get_children():
		remove_child(child)
		child.free()

	var container: SubViewportContainer = SubViewportContainer.new()
	container.name = "PortraitViewportContainer"
	container.stretch = true
	container.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(container)

	var viewport: SubViewport = SubViewport.new()
	viewport.name = "PortraitViewport"
	viewport.size = Vector2i(640, 420)
	viewport.own_world_3d = true
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	container.add_child(viewport)

	_build_world(viewport)
	_build_npc(viewport)
	_build_camera(viewport)


func _build_world(viewport: SubViewport) -> void:
	var env: Environment = Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color8(32, 42, 58)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color8(168, 188, 210)
	env.ambient_light_energy = 0.7
	var world_env: WorldEnvironment = WorldEnvironment.new()
	world_env.name = "PortraitEnvironment"
	world_env.environment = env
	viewport.add_child(world_env)

	var sun: DirectionalLight3D = DirectionalLight3D.new()
	sun.name = "PortraitLight"
	sun.rotation_degrees = Vector3(-50, 160, 0) ## спереди-сверху на модель (лицо смотрит на -Z)
	sun.light_color = Color8(255, 240, 214)
	sun.light_energy = 1.05
	sun.shadow_enabled = true
	viewport.add_child(sun)

	var fill: DirectionalLight3D = DirectionalLight3D.new()
	fill.name = "PortraitFill"
	fill.rotation_degrees = Vector3(-30, 205, 0)
	fill.light_color = Color8(180, 200, 230)
	fill.light_energy = 0.35
	viewport.add_child(fill)

	# Фон-стена и пол с коллайдером (модель стоит, CharacterBody не проваливается).
	var backdrop_mat: StandardMaterial3D = _mat(Color8(44, 56, 72))
	var backdrop: MeshInstance3D = _box(Vector3(9.0, 4.5, 0.1), backdrop_mat)
	backdrop.name = "Backdrop"
	backdrop.position = Vector3(0, 1.8, 1.15)
	backdrop.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	viewport.add_child(backdrop)

	var floor_mat: StandardMaterial3D = _mat(Color8(52, 60, 70))
	var floor_mesh: CylinderMesh = CylinderMesh.new()
	floor_mesh.top_radius = 1.15
	floor_mesh.bottom_radius = 1.25
	floor_mesh.height = 0.06
	floor_mesh.radial_segments = 20
	var floor_disc: MeshInstance3D = MeshInstance3D.new()
	floor_disc.name = "FloorDisc"
	floor_disc.mesh = floor_mesh
	floor_disc.material_override = floor_mat
	floor_disc.position = Vector3(0, -0.03, 0)
	viewport.add_child(floor_disc)

	var body: StaticBody3D = StaticBody3D.new()
	body.name = "PortraitFloorCollision"
	viewport.add_child(body)
	var shape: CollisionShape3D = CollisionShape3D.new()
	var box: BoxShape3D = BoxShape3D.new()
	box.size = Vector3(3.0, 0.2, 3.0)
	shape.shape = box
	shape.position = Vector3(0, -0.1, 0)
	body.add_child(shape)


func _build_npc(viewport: SubViewport) -> void:
	var packed: PackedScene = load("res://scenes/character/Detective.tscn")
	_model = packed.instantiate() as Node3D
	_model.name = "NpcModel"
	_model.set("is_player", false)
	_model.set("coat_color", npc_coat_color)
	_model.set("hat_color", npc_hat_color)
	viewport.add_child(_model)
	# Игроковой физики тут нет: иначе detective_player каждый тик сбрасывает позу рук.
	_model.set_physics_process(false)


func _build_camera(viewport: SubViewport) -> void:
	var camera: Camera3D = Camera3D.new()
	camera.name = "PortraitCamera"
	camera.position = Vector3(0, camera_height, -camera_distance)
	camera.rotation_degrees = Vector3(-9, 180, 0) ## смотрим на лицо (+Z), чуть сверху вниз
	camera.fov = camera_fov
	camera.current = true
	viewport.add_child(camera)


func _process(delta: float) -> void:
	_time += delta
	if _model == null:
		return
	if _shoulder_left == null:
		# shoulder_* живут на дочернем узле Model, не на корне CharacterBody.
		var model_node: Node3D = _model.get_node_or_null("Model") as Node3D
		if model_node:
			_shoulder_left = model_node.get("shoulder_left") as Node3D
			_shoulder_right = model_node.get("shoulder_right") as Node3D
			_head = model_node.get("head_pivot") as Node3D
	if _shoulder_left == null or _head == null:
		return ## модель ещё строится (deferred build)

	var target: Dictionary = POSES[_emotion]
	var blend: float = 1.0 - exp(-6.0 * delta)
	_arm_z = lerpf(_arm_z, float(target["arm_z"]), blend)
	_arm_x = lerpf(_arm_x, float(target["arm_x"]), blend)
	_head_down = lerpf(_head_down, float(target["head_down"]), blend)
	_head_tilt = lerpf(_head_tilt, float(target["head_tilt"]), blend)

	var bob_freq: float = float(target["bob_freq"])
	var nod: float = sin(_time * bob_freq) * 2.5
	_shoulder_left.rotation_degrees.z = -_arm_z
	_shoulder_right.rotation_degrees.z = _arm_z
	_shoulder_left.rotation.x = _arm_x
	_shoulder_right.rotation.x = _arm_x
	_head.rotation_degrees = Vector3(-_head_down - nod, 0, _head_tilt + nod * 0.4)
	_model.position.y = sin(_time * bob_freq) * float(target["bob_amp"])


func _mat(color: Color) -> StandardMaterial3D:
	var m: StandardMaterial3D = StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = 0.95
	return m


func _box(size: Vector3, mat: Material) -> MeshInstance3D:
	var mesh: BoxMesh = BoxMesh.new()
	mesh.size = size
	var mi: MeshInstance3D = MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	return mi
