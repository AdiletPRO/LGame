extends Node
## Дымовой тест 3D-базы:
##   godot --headless --path . res://tests/WorldSmokeTest.tscn
## Проверяет карту (здания/коллайдер земли), модель (пивоты рук),
## движение вперёд от камеры и подсказку у NPC.

var _failures: Array[String] = []


func _ready() -> void:
	_run()


func _check(condition: bool, message: String) -> void:
	if condition:
		print("PASS: ", message)
	else:
		_failures.append(message)
		printerr("FAIL: ", message)


func _has_path(root: Node, path: String) -> bool:
	return root.get_node_or_null(NodePath(path)) != null


func _run() -> void:
	var world: Node3D = (load("res://scenes/world/World.tscn") as PackedScene).instantiate()
	add_child(world)
	await get_tree().physics_frame
	await get_tree().physics_frame

	for required: String in [
		"Village/PoliceOffice", "Village/Store", "Village/Manor", "Village/Barn",
		"Village/HouseWest", "Village/HouseSouth", "Village/CrimeScene", "Village/Bridge",
		"Village/GroundCollision", "Village/PoliceCar", "Village/Tractor", "Village/Well",
		"Detective/Model/ShoulderL", "Detective/Model/ShoulderR", "Detective/Model/Head",
		"Detective/CollisionShape3D", "CameraRig/SpringArm3D/Camera3D", "HUD/PromptLabel",
		"Caretaker/NpcDetective", "Caretaker/InteractArea",
	]:
		_check(_has_path(world, required), "есть узел " + required)

	var detective: CharacterBody3D = world.get_node("Detective") as CharacterBody3D
	var npc: CharacterBody3D = world.get_node("Caretaker/NpcDetective") as CharacterBody3D
	_check(not bool(npc.get("is_player")), "NPC: is_player=false")
	var model: Node3D = detective.get_node("Model") as Node3D
	_check(model.get("shoulder_left") != null and model.get("shoulder_right") != null, "пивоты рук назначены (A-pose)")
	_check(model.get_node_or_null(NodePath("Fedora")) == null, "Fedora внутри Head, не в корне модели")

	_check(str(ProjectSettings.get_setting("application/run/main_scene")) == "res://scenes/world/World.tscn", "главная сцена игры — World (3D-мир)")

	var start_pos: Vector3 = detective.global_position
	Input.action_press("move_forward")
	await get_tree().create_timer(0.6).timeout
	Input.action_release("move_forward")
	var moved: Vector3 = detective.global_position - start_pos
	_check(moved.x > 1.0, "после W детектив ушёл на восток от камеры (dx=%.2f)" % moved.x)

	# Подсказка у NPC: ставим игрока рядом и ждём физику области.
	var caretaker: Node3D = world.get_node("Caretaker") as Node3D
	detective.global_position = caretaker.global_position + Vector3(0, 0.1, 1.0)
	await get_tree().physics_frame
	await get_tree().physics_frame
	await get_tree().create_timer(0.3).timeout
	var prompt: Label = world.get_node("HUD/PromptLabel") as Label
	_check(prompt.text != "", "подсказка у NPC показана: " + prompt.text)

	# Диалог: жилой 3D-портрет NPC в Main.tscn реагирует на эмоцию позой.
	var dialogue: Node = (load("res://scenes/Main.tscn") as PackedScene).instantiate()
	add_child(dialogue)
	await get_tree().create_timer(0.8).timeout
	var portrait: Node = dialogue.get_node("%NpcPortrait")
	_check(_has_path(portrait, "PortraitViewportContainer/PortraitViewport/NpcModel"), "диалог: 3D-портрет собран")
	_check(_has_path(dialogue, "UI/RootVBox/GamePanel/TopBar/VillageButton"), "диалог: есть кнопка «В деревню»")
	dialogue.call("_apply_emotion", "angry")
	_check(str(portrait.call("get_emotion")) == "angry", "диалог: set_emotion(angry) применён")
	await get_tree().create_timer(0.8).timeout
	var shoulder_l: Node3D = portrait.get_node_or_null(NodePath("PortraitViewportContainer/PortraitViewport/NpcModel/Model/ShoulderL")) as Node3D
	_check(shoulder_l != null and shoulder_l.rotation_degrees.z > -15.0, "диалог: angry опускает руки из A-pose (z=%.1f)" % (shoulder_l.rotation_degrees.z if shoulder_l else 999.0))
	dialogue.queue_free()

	if _failures.is_empty():
		print("WORLD_SMOKE_OK")
		get_tree().quit(0)
	else:
		printerr("WORLD_SMOKE_FAILED: %d проверок" % _failures.size())
		get_tree().quit(1)
