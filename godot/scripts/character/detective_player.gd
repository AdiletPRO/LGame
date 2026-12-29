extends CharacterBody3D
## Игрок (is_player=true) или NPC-статист (false).
## WASD + автоповорот модели по движению + взмах рук A-pose при ходьбе.
## Камера берётся из соседнего узла CameraRig (группа "camera_rig"), если есть.

@export var is_player: bool = true
@export var move_speed: float = 4.2
@export var coat_color: Color = Color8(201, 169, 124)
@export var hat_color: Color = Color8(185, 155, 110)

var _model: Node3D
var _camera_rig: Node3D
var _walk_phase: float = 0.0
var _moving: bool = false

static var _actions_registered: bool = false


static func _ensure_actions() -> void:
	if _actions_registered:
		return
	_actions_registered = true
	var defs: Dictionary = {
		"move_forward": [KEY_W],
		"move_back": [KEY_S],
		"move_left": [KEY_A],
		"move_right": [KEY_D],
		"interact": [KEY_E],
		"sprint": [KEY_SHIFT],
	}
	for action: String in defs.keys():
		if not InputMap.has_action(action):
			InputMap.add_action(action)
		for keycode: int in defs[action]:
			var ev: InputEventKey = InputEventKey.new()
			ev.physical_keycode = keycode as Key
			InputMap.action_add_event(action, ev)


func _enter_tree() -> void:
	# Модель ещё не построена (её _ready — deferred), цвета успеваем пробросить.
	_model = get_node_or_null("Model") as Node3D
	if _model:
		_model.set("coat_color", coat_color)
		_model.set("hat_color", hat_color)


func _ready() -> void:
	_ensure_actions()
	if _model == null:
		_model = get_node_or_null("Model") as Node3D
	if _model:
		_model.call("build")
	if is_player:
		add_to_group("player")
		# После возвращения из диалога оказываемся там же, где ушли в допрос.
		global_position = GameState.world_return_position
		rotation.y = GameState.world_return_yaw
	# CameraRig в World.tscn идёт после Detective в дереве: его _ready ещё не
	# отработал и в группу он не встал. Берём соседний узел по пути, с фолбэком ниже.
	if get_parent():
		_camera_rig = get_parent().get_node_or_null("CameraRig") as Node3D
	if _camera_rig == null:
		var rigs: Array[Node] = get_tree().get_nodes_in_group("camera_rig")
		if not rigs.is_empty():
			_camera_rig = rigs[0] as Node3D


func _physics_process(delta: float) -> void:
	if not is_on_floor():
		velocity.y -= 20.0 * delta
	elif velocity.y < 0.0:
		velocity.y = -1.0

	var input_dir: Vector3 = Vector3.ZERO
	if is_player:
		if _camera_rig == null:
			_camera_rig = get_tree().get_first_node_in_group("camera_rig") as Node3D
		var axes: Vector2 = Input.get_vector("move_left", "move_right", "move_forward", "move_back")
		input_dir = Vector3(axes.x, 0.0, axes.y)
		if _camera_rig:
			input_dir = (_camera_rig.global_transform.basis * input_dir)
			input_dir.y = 0.0
		if input_dir.length() > 1.0:
			input_dir = input_dir.normalized()
		if Input.is_action_pressed("sprint"):
			input_dir *= 1.6

	var target_h: Vector3 = input_dir * move_speed
	var blend: float = 1.0 - exp(-10.0 * delta)
	velocity.x = lerpf(velocity.x, target_h.x, blend)
	velocity.z = lerpf(velocity.z, target_h.z, blend)
	move_and_slide()

	_moving = Vector3(velocity.x, 0.0, velocity.z).length() > 0.15
	if _model:
		if _moving:
			_walk_phase += delta * Vector3(velocity.x, 0, velocity.z).length() * 1.9
			var swing: float = sin(_walk_phase) * 0.55
			_model.call("set_arm_swing", swing, -swing)
			_model.position.y = absf(sin(_walk_phase)) * 0.04
		else:
			_model.call("set_arm_swing", 0.0, 0.0)
			_model.position.y = lerpf(_model.position.y, 0.0, blend)
		if _moving:
			var dir: Vector3 = Vector3(velocity.x, 0.0, velocity.z).normalized()
			var target_yaw: float = atan2(-dir.x, -dir.z)
			rotation.y = lerp_angle(rotation.y, target_yaw, 1.0 - exp(-12.0 * delta))
