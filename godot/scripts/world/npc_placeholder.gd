extends Node3D
## Заглушка интерактива NPC: игрок рядом — над головой "!", на HUD подсказка.
## Следующий шаг спринта: по interact открывать сцену диалога Main.tscn.

var _near: bool = false


func _ready() -> void:
	var area: Area3D = $InteractArea as Area3D
	area.body_entered.connect(_on_body_entered)
	area.body_exited.connect(_on_body_exited)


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
