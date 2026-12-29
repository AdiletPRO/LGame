extends CanvasLayer
## Подсказки поверх 3D-мира (пока одна строка: подход к NPC).

@onready var _prompt: Label = $PromptLabel


func _ready() -> void:
	add_to_group("hud")
	_prompt.text = ""
	var hint: Label = Label.new()
	hint.name = "HintLabel"
	hint.text = "WASD — движение • Shift — бег • Клик — камера • E у NPC — допрос"
	hint.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hint.offset_left = 14.0
	hint.offset_top = 10.0
	hint.offset_right = 760.0
	hint.offset_bottom = 42.0
	hint.add_theme_font_size_override("font_size", 17)
	hint.add_theme_color_override("font_outline_color", Color8(20, 18, 14))
	hint.add_theme_constant_override("outline_size", 6)
	add_child(hint)


func set_prompt(text: String) -> void:
	_prompt.text = text
