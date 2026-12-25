extends Node3D
## Третье лицо: следует за целью (Detective), yaw — мышью при захвате
## (клик по окну) или Q, pitch клампится. SpringArm не даёт камере уйти в здания.

@export var target_path: NodePath = NodePath("../Detective")
@export var follow_speed: float = 8.0

var _target: Node3D
var _yaw: float = 0.0
var _pitch: float = -0.42

@onready var _spring: SpringArm3D = $SpringArm3D


func _ready() -> void:
	add_to_group("camera_rig")
	_target = get_node_or_null(target_path) as Node3D
	if _target:
		global_position = _target.global_position + Vector3(0.0, 1.6, 0.0)
		_exclude_collisions(_target)
	_yaw = rotation.y
	_spring.rotation.x = _pitch


func _exclude_collisions(node: Node) -> void:
	# Рука камеры не должна упираться в капсулу самого персонажа.
	if node is CollisionObject3D:
		_spring.add_excluded_object((node as CollisionObject3D).get_rid())
	for child: Node in node.get_children():
		_exclude_collisions(child)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		if Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		_yaw -= event.relative.x * 0.004
		_pitch = clampf(_pitch - event.relative.y * 0.003, -1.2, -0.08)
		_spring.rotation.x = _pitch
	elif event is InputEventScreenDrag:
		_yaw -= event.relative.x * 0.006
		_pitch = clampf(_pitch - event.relative.y * 0.004, -1.2, -0.08)
		_spring.rotation.x = _pitch


func _process(delta: float) -> void:
	if Input.is_physical_key_pressed(KEY_Q):
		_yaw += delta * 1.8
	if Input.is_physical_key_pressed(KEY_R):
		_yaw -= delta * 1.8
	rotation.y = _yaw
	if _target:
		var blend: float = 1.0 - exp(-follow_speed * delta)
		var focus: Vector3 = _target.global_position + Vector3(0.0, 1.6, 0.0)
		global_position = global_position.lerp(focus, blend)
