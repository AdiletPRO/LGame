extends Node
## Autoload: ходит в POST /api/turn, либо в локальный mock.
##
## Живой транспорт — дословная копия клиентского пакета партнёра
## (scripts/api_client.gd, TurnApiClient extends HTTPRequest; его API:
## send_turn(player_text, state) -> bool, сигналы turn_received /
## request_failed). Здесь он адаптирован к нашему контракту сцены:
##   send_turn(request: Dictionary)          — как и раньше, main.gd не меняется
##   turn_received(response) / turn_failed(msg) / busy_changed(busy)
## apply_turn_to_state() партнёра НЕ используем: ответ применяет только
## GameState.apply_response() (иначе дельты применятся дважды, а историю
## реплик партнёрский метод не ведёт). USE_MOCK=false — живой сервер.

signal turn_received(response: Dictionary)
signal turn_failed(message: String)
signal busy_changed(busy: bool)

const TURN_CLIENT_SCRIPT: GDScript = preload("res://scripts/api_client.gd")
const USE_MOCK_DEFAULT: bool = false
const MOCK_PATH: String = "res://data/mock.json"
const API_URL: String = "https://lgame-ai-proxy.simajbar65.workers.dev/api/turn"
const MOCK_DELAY_SEC: float = 0.6 ## имитация сети: кнопка реально блокируется

## true — локальный mock.json (офлайн), false — живой /api/turn партнёра.
var USE_MOCK: bool = USE_MOCK_DEFAULT

var _busy: bool = false
var _turn_client: HTTPRequest ## TurnApiClient из scripts/api_client.gd


func _ready() -> void:
	_turn_client = TURN_CLIENT_SCRIPT.new() as HTTPRequest
	_turn_client.set("api_url", API_URL)
	add_child(_turn_client)
	_turn_client.connect("turn_received", _on_live_turn_received)
	_turn_client.connect("request_failed", _on_live_turn_failed)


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


# --- Живой режим: делегируем TurnApiClient партнёра ----------------------------

func _send_http(request: Dictionary) -> void:
	var started: Variant = _turn_client.call("send_turn", str(request.get("player_text", "")), request)
	if not bool(started) and _busy:
		# Партнёрский клиент сам шлёт request_failed при ошибках запуска;
		# сюда попадаем только если сигнал не пришёл (был занят) — не висим в busy.
		_fail("Не удалось запустить запрос к серверу. Попробуй ещё раз.")


func _on_live_turn_received(data: Dictionary) -> void:
	if str(data.get("npc_text", "")).strip_edges() == "":
		_fail("Ответ сервера без поля npc_text — сверьтесь с contract.json.")
		return
	_set_busy(false)
	turn_received.emit(data)


func _on_live_turn_failed(message: String) -> void:
	_fail(message)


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
