extends Control
## Экран допроса. Вся логика состояния — в Autoload GameState,
## вся сеть/мок — в Autoload ApiClient. Здесь только узлы и сигналы.

@onready var _setup_panel: PanelContainer = %SetupPanel
@onready var _language_option: OptionButton = %LanguageOption
@onready var _level_option: OptionButton = %LevelOption
@onready var _start_button: Button = %StartButton

@onready var _game_panel: VBoxContainer = %GamePanel
@onready var _emotion_label: Label = %EmotionLabel
@onready var _npc_portrait: PanelContainer = %NpcPortrait ## живой 3D-портрет (npc_portrait_3d.gd)
@onready var _npc_reply: RichTextLabel = %NpcReplyLabel
@onready var _trust_bar: ProgressBar = %TrustBar
@onready var _suspicion_bar: ProgressBar = %SuspicionBar
@onready var _trust_label: Label = %TrustLabel
@onready var _suspicion_label: Label = %SuspicionLabel
@onready var _notebook: TabContainer = %Notebook
@onready var _clue_list: ItemList = %ClueList
@onready var _weak_spots_list: ItemList = %WeakSpotsList
@onready var _player_input: LineEdit = %PlayerInput
@onready var _char_count: Label = %CharCountLabel
@onready var _send_button: Button = %SendButton
@onready var _status_label: Label = %StatusLabel

@onready var _end_overlay: PanelContainer = %EndOverlay
@onready var _end_title: Label = %EndTitleLabel
@onready var _end_text: Label = %EndTextLabel
@onready var _restart_button: Button = %RestartButton

var _pending_player_text: String = ""

const _CLUE_DESCRIPTIONS: Dictionary = {
	"key_on_workbench": "Ключ лежал на верстаке, потом пропал",
	"apprentice_visit": "Подмастерье Марк заходил в кузницу тем вечером",
	"debt_motive": "У Марка долги — ключ открывал сейф Томаса",
	"button_found": "Пуговица Марка найдена у двери кузницы",
	"saw_lantern": "Видел фонарь у крыльца в 21:00",
	"alibi_broken": "Алиби разрушено: NPC не был внутри",
}


func _ready() -> void:
	_notebook.set_tab_title(0, "Улики")
	_notebook.set_tab_title(1, "Заметки по речи")

	for language: String in GameState.LANGUAGES:
		_language_option.add_item(language)
	for level: String in GameState.LEVELS:
		_level_option.add_item(level)

	_player_input.max_length = GameState.MAX_INPUT_LENGTH
	_player_input.placeholder_text = "Спросите NPC... (до %d символов)" % GameState.MAX_INPUT_LENGTH

	_start_button.pressed.connect(_on_start_pressed)
	_restart_button.pressed.connect(_on_restart_pressed)
	_send_button.pressed.connect(_try_send)
	_player_input.text_submitted.connect(func(_text: String) -> void: _try_send())
	_player_input.text_changed.connect(_on_input_changed)

	ApiClient.turn_received.connect(_on_turn_received)
	ApiClient.turn_failed.connect(_on_turn_failed)
	ApiClient.busy_changed.connect(_on_busy_changed)
	GameState.state_changed.connect(_refresh)

	var top_bar: Node = get_node_or_null("UI/RootVBox/GamePanel/TopBar")
	if top_bar:
		var village_button: Button = Button.new()
		village_button.name = "VillageButton"
		village_button.text = "← В деревню"
		village_button.pressed.connect(_go_to_village)
		top_bar.add_child(village_button)

	_apply_emotion("neutral")
	_refresh()


# --- Флоу ---------------------------------------------------------------------

func _on_start_pressed() -> void:
	var language: String = _language_option.get_item_text(_language_option.selected)
	var level: String = _level_option.get_item_text(_level_option.selected)
	if GameState.start_game(language, level):
		_npc_reply.text = "…"
		_status_label.text = "Задайте первый вопрос. Спрашивайте про ночь, фонарь и алиби."
		_player_input.grab_focus()


func _on_restart_pressed() -> void:
	_pending_player_text = ""
	_player_input.clear()
	_npc_reply.text = "…"
	_status_label.text = ""
	_end_overlay.visible = false
	GameState.reset()


func _try_send() -> void:
	if not GameState.is_playing() or ApiClient.is_busy():
		return
	var text: String = _player_input.text.strip_edges()
	if text == "":
		_status_label.text = "Вопрос пустой — напишите что-нибудь NPC."
		return
	_pending_player_text = text.substr(0, GameState.MAX_INPUT_LENGTH)
	ApiClient.send_turn(GameState.build_request(_pending_player_text))


func _on_turn_received(response: Dictionary) -> void:
	var player_text: String = _pending_player_text
	_pending_player_text = ""
	GameState.apply_response(player_text, response) ## сюда же clamp, история, концовка

	_npc_reply.text = str(response.get("npc_text", ""))
	_apply_emotion(str(response.get("emotion", "neutral")))
	_player_input.clear()
	_on_input_changed("")

	if GameState.last_grammar_note != "":
		_status_label.text = "Заметка по речи: " + GameState.last_grammar_note
	elif GameState.last_off_topic:
		_status_label.text = "NPC ушёл от темы. Вернитесь к ночи и фонарю."
	else:
		_status_label.text = ""
	if GameState.is_playing():
		_player_input.grab_focus()


func _on_turn_failed(message: String) -> void:
	_pending_player_text = ""
	_status_label.text = "Ошибка: %s Текст вопроса сохранён — можно повторить." % message
	_player_input.grab_focus()


func _on_busy_changed(busy: bool) -> void:
	_send_button.disabled = busy
	_send_button.text = "Ждём ответ…" if busy else "Отправить"
	_player_input.editable = not busy
	if busy:
		_status_label.text = "NPC думает…"


# --- Отображение ---------------------------------------------------------------

func _on_input_changed(text: String) -> void:
	_char_count.text = "%d/%d" % [text.length(), GameState.MAX_INPUT_LENGTH]


func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("ui_cancel"):
		_go_to_village()


func _go_to_village() -> void:
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	get_tree().change_scene_to_file("res://scenes/world/World.tscn")


func _apply_emotion(emotion: String) -> void:
	_emotion_label.text = "Эмоция: %s" % emotion
	if _npc_portrait.has_method("set_emotion"):
		_npc_portrait.call("set_emotion", emotion)


func _refresh() -> void:
	_setup_panel.visible = GameState.phase == GameState.Phase.SETUP
	_game_panel.visible = GameState.phase != GameState.Phase.SETUP

	_trust_bar.value = GameState.trust
	_suspicion_bar.value = GameState.suspicion
	_trust_label.text = "Доверие: %d" % GameState.trust
	_suspicion_label.text = "Подозрение: %d" % GameState.suspicion

	_clue_list.clear()
	if GameState.clue_flags.is_empty():
		_clue_list.add_item("Пока пусто: спрашивайте про фонарь и алиби")
	else:
		for flag: String in GameState.clue_flags:
			_clue_list.add_item("%s — %s" % [flag, _CLUE_DESCRIPTIONS.get(flag, "")])

	_weak_spots_list.clear()
	if GameState.weak_spots.is_empty():
		_weak_spots_list.add_item("Ошибок речи пока не отмечено")
	else:
		for spot: String in GameState.weak_spots:
			_weak_spots_list.add_item(spot)

	match GameState.phase:
		GameState.Phase.WIN:
			_end_overlay.visible = true
			_end_title.text = "Дело раскрыто"
			if GameState.last_ending == "solved_true":
				_end_text.text = "Вы назвали Марка при наличии улик. Томас признался: ключ взял подмастерье из-за долгов."
			else:
				_end_text.text = "Флаг alibi_broken получен: NPC сознался. Отличная работа на выбранном языке."
		GameState.Phase.LOSE:
			_end_overlay.visible = true
			match GameState.last_ending:
				"solved_false_suspect":
					_end_title.text = "Ложный след"
					_end_text.text = "Вы поверили в незнакомца или обвинили Томаса без улик. Дело не раскрыто."
				"wrong_arrest":
					_end_title.text = "Неверный арест"
					_end_text.text = "Под давлением Томас ложно признался, но настоящий вор Марк ушёл. Допрос провален."
				"walkout":
					_end_title.text = "Допрос сорван"
					_end_text.text = "Подозрение достигло 80: Томас прекратил допрос и выставил вас из кузницы."
				_:
					_end_title.text = "Допрос провален"
					_end_text.text = "Подозрение достигло 80: NPC замкнулся и отказался говорить."
		_:
			_end_overlay.visible = false
