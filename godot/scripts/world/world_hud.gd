extends CanvasLayer
## Подсказки поверх 3D-мира (пока одна строка: подход к NPC).

@onready var _prompt: Label = $PromptLabel


func _ready() -> void:
	add_to_group("hud")
	_prompt.text = ""


func set_prompt(text: String) -> void:
	_prompt.text = text
