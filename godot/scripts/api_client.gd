class_name TurnApiClient
extends HTTPRequest

## HTTP-клиент для POST /api/turn (LGame, контракт v1.0, Этап 4).
## Attach к узлу HTTPRequest или создайте через TurnApiClient.new(), затем добавьте в дерево сцены.
## Поля запроса/ответа строго по contract.json:
##   запрос:  player_text, language, level, trust, suspicion, clue_flags, weak_spots, recent_history
##   ответ:   npc_text, emotion, trust_delta, suspicion_delta, clue_flags, grammar_note,
##            weak_spots, off_topic, ending

@export var api_url: String = "https://lgame-ai-proxy.simajbar65.workers.dev/api/turn"

## Защита от двойной отправки: true, пока HTTPRequest не завершил текущий запрос.
var is_busy: bool = false

signal turn_received(data: Dictionary)
signal request_failed(error_message: String)

const REQUEST_TIMEOUT_SECONDS: float = 35.0 ## 20 -> 35: сервер с фолбэком двух моделей отвечает до ~25 c (stub-fallback)
const MAX_PLAYER_TEXT_LENGTH: int = 160
const MAX_HISTORY_ITEMS: int = 6
const DEFAULT_LANGUAGE: String = "English"
const DEFAULT_LEVEL: String = "A2"
const DEFAULT_TRUST: int = 50
const DEFAULT_SUSPICION: int = 20


func _ready() -> void:
	_ensure_configured()


func _ensure_configured() -> void:
	# Таймаут HTTPRequest в Godot 4 задаётся в секундах: 20 с на запрос.
	timeout = REQUEST_TIMEOUT_SECONDS
	if not request_completed.is_connected(_on_request_completed):
		request_completed.connect(_on_request_completed)


## Отправляет ход игрока на бэкенд.
## state — текущее состояние игры (language, level, trust, suspicion,
## clue_flags, weak_spots, recent_history, опционально ending).
## Возвращает true, если запрос успешно запущен; результат придёт в сигнале
## turn_received или request_failed.
func send_turn(player_text: String, state: Dictionary) -> bool:
	_ensure_configured()

	if is_busy:
		push_warning("TurnApiClient: запрос уже выполняется (is_busy = true)")
		return false

	var text: String = player_text.strip_edges()
	if text.is_empty():
		request_failed.emit("player_text must not be empty")
		return false
	if text.length() > MAX_PLAYER_TEXT_LENGTH:
		request_failed.emit("player_text must be at most %d characters" % MAX_PLAYER_TEXT_LENGTH)
		return false

	var payload: Dictionary = {
		"player_text": text,
		"language": str(state.get("language", DEFAULT_LANGUAGE)),
		"level": str(state.get("level", DEFAULT_LEVEL)),
		"trust": clampi(int(state.get("trust", DEFAULT_TRUST)), 0, 100),
		"suspicion": clampi(int(state.get("suspicion", DEFAULT_SUSPICION)), 0, 100),
		"clue_flags": _string_array(state.get("clue_flags", [])),
		"weak_spots": _string_array(state.get("weak_spots", [])),
		"recent_history": _history_array(state.get("recent_history", [])),
	}

	var headers: PackedStringArray = PackedStringArray(["Content-Type: application/json"])
	var body: String = JSON.stringify(payload)

	is_busy = true
	var request_error: Error = request(api_url, headers, HTTPClient.METHOD_POST, body)
	if request_error != OK:
		is_busy = false
		request_failed.emit("Failed to start HTTP request: %s" % error_string(request_error))
		return false
	return true


## Применяет ответ сервера к состоянию игры:
## - trust/suspicion: дельта clamp [-10, 10] (contract.json), итог clamp [0, 100];
## - clue_flags дописываются без дубликатов (существующие не сбрасываются);
## - weak_spots объединяются без дубликатов;
## - ending сохраняется в state["ending"].
func apply_turn_to_state(state: Dictionary, data: Dictionary) -> void:
	var trust_delta: int = clampi(int(data.get("trust_delta", 0)), -10, 10)
	var suspicion_delta: int = clampi(int(data.get("suspicion_delta", 0)), -10, 10)
	var current_trust: int = clampi(int(state.get("trust", DEFAULT_TRUST)), 0, 100)
	var current_suspicion: int = clampi(int(state.get("suspicion", DEFAULT_SUSPICION)), 0, 100)
	state["trust"] = clampi(current_trust + trust_delta, 0, 100)
	state["suspicion"] = clampi(current_suspicion + suspicion_delta, 0, 100)

	var flags: Array = []
	var existing_flags: Variant = state.get("clue_flags", [])
	if typeof(existing_flags) == TYPE_ARRAY:
		for flag in existing_flags:
			if typeof(flag) == TYPE_STRING and not flags.has(flag):
				flags.append(flag)
	var incoming_flags: Variant = data.get("clue_flags", [])
	if typeof(incoming_flags) == TYPE_ARRAY:
		for flag in incoming_flags:
			if typeof(flag) == TYPE_STRING and not flags.has(flag):
				flags.append(flag)
	state["clue_flags"] = flags

	var weak_spots: Array = []
	var existing_weak: Variant = state.get("weak_spots", [])
	if typeof(existing_weak) == TYPE_ARRAY:
		for spot in existing_weak:
			if typeof(spot) == TYPE_STRING and not weak_spots.has(spot):
				weak_spots.append(spot)
	var incoming_weak: Variant = data.get("weak_spots", [])
	if typeof(incoming_weak) == TYPE_ARRAY:
		for spot in incoming_weak:
			if typeof(spot) == TYPE_STRING and not weak_spots.has(spot):
				weak_spots.append(spot)
	state["weak_spots"] = weak_spots

	if data.has("ending"):
		state["ending"] = str(data.get("ending", ""))
	elif not state.has("ending"):
		state["ending"] = ""


func _string_array(value: Variant) -> Array:
	var result: Array = []
	if typeof(value) == TYPE_ARRAY:
		for item in value:
			if typeof(item) == TYPE_STRING:
				result.append(item)
	return result


func _history_array(value: Variant) -> Array:
	var result: Array = []
	if typeof(value) == TYPE_ARRAY:
		for item in value:
			if typeof(item) == TYPE_DICTIONARY:
				var role: Variant = item.get("role", "")
				var text: Variant = item.get("text", "")
				if (role == "player" or role == "npc") and typeof(text) == TYPE_STRING:
					result.append({"role": str(role), "text": str(text)})
	if result.size() > MAX_HISTORY_ITEMS:
		result = result.slice(result.size() - MAX_HISTORY_ITEMS)
	return result


func _on_request_completed(
	result: int,
	response_code: int,
	_headers: PackedStringArray,
	body: PackedByteArray
) -> void:
	is_busy = false

	if result != HTTPRequest.RESULT_SUCCESS:
		if result == HTTPRequest.RESULT_TIMEOUT:
			request_failed.emit("Request timed out after %.0f s" % REQUEST_TIMEOUT_SECONDS)
		else:
			request_failed.emit("HTTPRequest failed (result code %d)" % result)
		return

	var response_text: String = body.get_string_from_utf8()
	if response_code < 200 or response_code >= 300:
		request_failed.emit(_format_http_error(response_code, response_text))
		return

	var json := JSON.new()
	var parse_error: Error = json.parse(response_text)
	if parse_error != OK:
		request_failed.emit(
			"Invalid JSON response: %s (line %d)" % [json.get_error_message(), json.get_error_line()]
		)
		return

	if typeof(json.data) != TYPE_DICTIONARY:
		request_failed.emit("Unexpected response format: expected a JSON object")
		return

	var data: Dictionary = json.data
	turn_received.emit(data)


func _format_http_error(response_code: int, response_text: String) -> String:
	var detail: String = response_text.strip_edges()
	var parsed: Variant = JSON.parse_string(response_text)
	if typeof(parsed) == TYPE_DICTIONARY:
		var error_value: Variant = parsed.get("error", "")
		if typeof(error_value) == TYPE_STRING and not error_value.is_empty():
			detail = error_value
	if detail.length() > 300:
		detail = detail.substr(0, 300)
	if detail.is_empty():
		return "HTTP %d" % response_code
	return "HTTP %d: %s" % [response_code, detail]
