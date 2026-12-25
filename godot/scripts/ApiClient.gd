extends Node
## Autoload: ходит в POST /api/turn, либо в локальный mock.
## Бэкендер меняет только USE_MOCK/API_URL здесь — Main и GameState не трогаются.

signal turn_received(response: Dictionary)
signal turn_failed(message: String)
signal busy_changed(busy: bool)

const USE_MOCK: bool = true
const MOCK_PATH: String = "res://data/mock.json"
const API_URL: String = "http://127.0.0.1:8000/api/turn" ## TODO(backend): реальный адрес после запуска сервера
const REQUEST_TIMEOUT_SEC: float = 15.0
const MOCK_DELAY_SEC: float = 0.6 ## имитация сети: кнопка реально блокируется

var _busy: bool = false
var _http: HTTPRequest


func _ready() -> void:
	_http = HTTPRequest.new()
	_http.timeout = REQUEST_TIMEOUT_SEC
	add_child(_http)
	_http.request_completed.connect(_on_http_completed)


func is_busy() -> bool:
	return _busy


## request — ровно turn_request из contract.json (GameState.build_request).
func send_turn(request: Dictionary) -> void:
	if _busy:
		return
	if str(request.get("player_text", "")).strip_edges() == "":
		turn_failed.emit("Пустой запрос: нет player_text.")
		return
	_set_busy(true)
	if USE_MOCK:
		_send_mock(request)
	else:
		_send_http(request)


func _set_busy(value: bool) -> void:
	if _busy == value:
		return
	_busy = value
	busy_changed.emit(value)


func _fail(message: String) -> void:
	_set_busy(false)
	turn_failed.emit(message)


# --- Mock: res://data/mock.json, кейс выбирается по turn_index -----------------

func _send_mock(request: Dictionary) -> void:
	if not FileAccess.file_exists(MOCK_PATH):
		_fail("Mock не найден: %s" % MOCK_PATH)
		return
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(MOCK_PATH))
	if parsed is not Dictionary or not (parsed as Dictionary).has("cases"):
		_fail("Mock повреждён: нет поля cases в %s" % MOCK_PATH)
		return

	var cases: Array = (parsed as Dictionary)["cases"]
	var history: Array = request.get("recent_history", [])
	var turn_index: int = int(history.size() / 2) ## пары player+npc; после обрезки до 6 это всё равно даёт финал на 4-м ходу
	var chosen: Dictionary = cases[cases.size() - 1]
	for case_value: Variant in cases:
		if case_value is Dictionary and int((case_value as Dictionary).get("turn_index", -1)) == turn_index:
			chosen = case_value
			break

	if is_inside_tree():
		await get_tree().create_timer(MOCK_DELAY_SEC).timeout
	_set_busy(false)
	turn_received.emit((chosen.get("response", {}) as Dictionary).duplicate(true))


# --- Боевой режим: POST /api/turn ---------------------------------------------

func _send_http(request: Dictionary) -> void:
	var headers: PackedStringArray = PackedStringArray(["Content-Type: application/json"])
	var err: Error = _http.request(API_URL, headers, HTTPClient.METHOD_POST, JSON.stringify(request))
	if err != OK:
		_fail("Не удалось отправить запрос (код %d). Сервер запущен на %s?" % [err, API_URL])


func _on_http_completed(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	if result != HTTPRequest.RESULT_SUCCESS:
		_fail("Сеть недоступна (result=%d). Сервер запущен на %s?" % [result, API_URL])
		return
	if response_code < 200 or response_code >= 300:
		_fail("HTTP %d от сервера: %s" % [response_code, body.get_string_from_utf8().strip_edges()])
		return
	var parsed: Variant = JSON.parse_string(body.get_string_from_utf8())
	if parsed is not Dictionary:
		_fail("Сервер вернул не JSON-объект.")
		return
	var response: Dictionary = parsed
	if str(response.get("npc_text", "")).strip_edges() == "":
		_fail("Ответ сервера без поля npc_text — сверьтесь с contract.json.")
		return
	_set_busy(false)
	turn_received.emit(response)
