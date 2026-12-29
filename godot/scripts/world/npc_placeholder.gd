extends Node3D
## Заглушка интерактива NPC: игрок рядом — над головой "!", на HUD подсказка.
## Следующий шаг спринта: по interact открывать сцену диалога Main.tscn.

var _near: bool = false
var _switching: bool = false


func _ready() -> void:
	if not InputMap.has_action("interact"):
		InputMap.add_action("interact")
		var ev: InputEventKey = InputEventKey.new()
		ev.physical_keycode = KEY_E
		InputMap.action_add_event("interact", ev)
	var area: Area3D = $InteractArea as Area3D
	area.body_entered.connect(_on_body_entered)
	area.body_exited.connect(_on_body_exited)


func _process(_delta: float) -> void:
	if _near and not _switching and Input.is_action_pressed("interact"):
		_switching = true
		var player: Node3D = get_tree().get_first_node_in_group("player") as Node3D
		if player:
			GameState.world_return_position = player.global_position
			GameState.world_return_yaw = player.rotation.y
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
		get_tree().change_scene_to_file("res://scenes/Main.tscn")


func _on_body_entered(body: Node3D) -> void:
	if body.is_in_group("player"):
		_near = true
		_notify_hud("E — допросить NPC (диалог: сцена Main.tscn)")


func _on_body_exited(body: Node3D) -> void:
	if body.is_in_group("player"):
		_near = false
		_notify_hud("")


func _notify_hud(text: String) -> void:
	var hud: Node = get_tree().get_first_node_in_group("hud")
	if hud and hud.has_method("set_prompt"):
		hud.call("set_prompt", text)
