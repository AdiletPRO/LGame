extends Node
## Autoload: состояние игры и единственный источник правды для UI.
## Имена полей совпадают с contract.json в корне репозитория.

signal state_changed
signal game_over(ending: String) ## "win" | "lose"

const LANGUAGES: Array[String] = ["English", "Spanish", "French", "Mandarin", "Kazakh"]
const LEVELS: Array[String] = ["A1", "A2", "B1"]
const EMOTIONS: Array[String] = ["neutral", "nervous", "angry", "cooperative"]
## Живой сервер (кейс кузнеца): первые четыре. Последние две — legacy
## мок-кейса про фонарь: сервер их тоже принимает/отдаёт для совместимости.
const CLUE_FLAGS: Array[String] = ["key_on_workbench", "apprentice_visit", "debt_motive", "button_found", "saw_lantern", "alibi_broken"]

const HISTORY_LIMIT: int = 6 ## recent_history: строго последние 4-6 реплик
const MAX_DELTA: int = 10
const MAX_INPUT_LENGTH: int = 160
const LOSE_SUSPICION: int = 80
const INITIAL_TRUST: int = 50
const INITIAL_SUSPICION: int = 20

enum Phase { SETUP, PLAYING, WIN, LOSE }

var phase: Phase = Phase.SETUP
var language: String = "English"
var level: String = "A1"
var trust: int = INITIAL_TRUST
var suspicion: int = INITIAL_SUSPICION
var clue_flags: Array[String] = []
var weak_spots: Array[String] = []
var recent_history: Array[Dictionary] = [] ## [{role: "player"|"npc", text: String}]
var last_grammar_note: String = ""
var last_off_topic: bool = false
var last_ending: String = "" ## сырой ending сервера: solved_true / solved_false_suspect / wrong_arrest / walkout ("" — игра идёт)
## Позиция игрока в 3D-мире: диалог (Main) и деревня (World) — разные сцены,
## Autoload живёт между ними, позиция сохраняется при уходе в допрос.
var world_return_position: Vector3 = Vector3(-10, 0.1, 12)
var world_return_yaw: float = -PI * 0.5


func is_playing() -> bool:
	return phase == Phase.PLAYING


func start_game(p_language: String, p_level: String) -> bool:
	if p_language not in LANGUAGES or p_level not in LEVELS:
		push_warning("GameState: недопустимые язык/уровень: %s / %s" % [p_language, p_level])
		return false
	language = p_language
	level = p_level
	trust = INITIAL_TRUST
	suspicion = INITIAL_SUSPICION
	clue_flags.clear()
	weak_spots.clear()
	recent_history.clear()
	last_grammar_note = ""
	last_off_topic = false
	last_ending = ""
	phase = Phase.PLAYING
	state_changed.emit()
	return true


func reset() -> void:
	phase = Phase.SETUP
	trust = INITIAL_TRUST
	suspicion = INITIAL_SUSPICION
	clue_flags.clear()
	weak_spots.clear()
	recent_history.clear()
	last_grammar_note = ""
	last_off_topic = false
	last_ending = ""
	state_changed.emit()


static func clamp_delta(value: int) -> int:
	return clampi(value, -MAX_DELTA, MAX_DELTA)


## Запрос для POST /api/turn: ровно поля turn_request из contract.json.
func build_request(player_text: String) -> Dictionary:
	return {
		"player_text": player_text.strip_edges().substr(0, MAX_INPUT_LENGTH),
		"language": language,
		"level": level,
		"trust": trust,
		"suspicion": suspicion,
		"clue_flags": clue_flags.duplicate(),
		"weak_spots": weak_spots.duplicate(),
		"recent_history": recent_history.duplicate(true),
	}


## Применяет ответ сервера (turn_response). Возвращает "" | "win" | "lose".
func apply_response(player_text: String, response: Dictionary) -> String:
	trust = clampi(trust + clamp_delta(int(response.get("trust_delta", 0))), 0, 100)
	suspicion = clampi(suspicion + clamp_delta(int(response.get("suspicion_delta", 0))), 0, 100)
	_merge_clues(response.get("clue_flags", []))
	_merge_weak_spots(response.get("weak_spots", []))
	last_grammar_note = str(response.get("grammar_note", ""))
	last_off_topic = bool(response.get("off_topic", false))

	_push_history("player", player_text)
	_push_history("npc", str(response.get("npc_text", "")))

	var ending: String = _check_ending(response)
	state_changed.emit()
	if ending != "":
		game_over.emit(ending)
	return ending


func _check_ending(response: Dictionary) -> String:
	last_ending = str(response.get("ending", ""))
	# Победа в приоритете (как на сервере): solved_true / legacy win / alibi_broken.
	if last_ending == "solved_true" or last_ending == "win" or "alibi_broken" in clue_flags:
		phase = Phase.WIN
		return "win"
	# Прочие финалы сервера — провал: неверный подозреваемый, ложный арест, уход.
	if last_ending in ["solved_false_suspect", "wrong_arrest", "walkout", "lose"] or suspicion >= LOSE_SUSPICION:
		phase = Phase.LOSE
		return "lose"
	return ""


func _merge_clues(raw: Variant) -> void:
	if raw is not Array:
		return
	for item: Variant in raw:
		var flag: String = str(item)
		if flag in CLUE_FLAGS and flag not in clue_flags:
			clue_flags.append(flag)


func _merge_weak_spots(raw: Variant) -> void:
	if raw is not Array:
		return
	for item: Variant in raw:
		var spot: String = str(item).strip_edges()
		if spot != "" and spot not in weak_spots:
			weak_spots.append(spot)


func _push_history(role: String, text: String) -> void:
	var clean: String = text.strip_edges()
	if clean == "":
		return
	recent_history.append({"role": role, "text": clean.substr(0, MAX_INPUT_LENGTH)})
	while recent_history.size() > HISTORY_LIMIT:
		recent_history.remove_at(0)
