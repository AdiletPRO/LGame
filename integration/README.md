# Godot 4 интеграция с бэкендом LGame

Готовый клиент для `POST /api/turn`: `integration/api_client.gd` (`TurnApiClient`, наследует `HTTPRequest`).

## Подключение за 3 шага

1. Скопируйте `integration/api_client.gd` в проект Godot, например в `res://scripts/api_client.gd`.
2. Добавьте в сцену узел `HTTPRequest` (или создайте `TurnApiClient.new()` из кода) и повесьте на него этот скрипт. При необходимости укажите `api_url` в инспекторе (по умолчанию задеплоенный Cloudflare Worker: `https://lgame-ai-proxy.simajbar65.workers.dev/api/turn`; для локальной разработки укажите `http://127.0.0.1:8787/api/turn`).
3. Подключите сигналы `turn_received(data: Dictionary)` и `request_failed(error_message: String)`, затем вызывайте `send_turn(player_text, state)`. Полученный ответ применяйте через `apply_turn_to_state(state, data)`.

```gdscript
extends Node

@onready var api: TurnApiClient = $HTTPRequest

var state: Dictionary = {
	"language": "English",
	"level": "A2",
	"trust": 50,
	"suspicion": 20,
	"clue_flags": [],
	"weak_spots": [],
	"recent_history": [],
	"ending": "",
}

func _ready() -> void:
	api.turn_received.connect(_on_turn_received)
	api.request_failed.connect(_on_request_failed)

func ask(player_text: String) -> void:
	# is_busy защищает от двойной отправки; метод вернёт false, пока идёт запрос.
	api.send_turn(player_text, state)

func _on_turn_received(data: Dictionary) -> void:
	api.apply_turn_to_state(state, data)
	print(data["npc_text"])
	if state["ending"] != "":
		print("Финал: ", state["ending"])

func _on_request_failed(error_message: String) -> void:
	push_warning("Ошибка запроса: " + error_message)
```

Возможности клиента:

- заголовок `Content-Type: application/json`, метод `POST`, таймаут 20 секунд;
- флаг `is_busy` — повторный вызов `send_turn`, пока запрос не завершён, возвращает `false`;
- сигналы `turn_received(data: Dictionary)` и `request_failed(error_message: String)`;
- `apply_turn_to_state(state, data)` обновляет `trust`/`suspicion` (дельта clamp `[-10, 10]`, итог clamp `0..100`), дописывает `clue_flags` и `weak_spots` без дубликатов и сохраняет `ending`.

## Формат запроса

`POST https://lgame-ai-proxy.simajbar65.workers.dev/api/turn`

Для локальной разработки с `backend/server.js`: `POST http://127.0.0.1:8787/api/turn`.

```json
{
  "player_text": "Where was the key?",
  "language": "English",
  "level": "A2",
  "trust": 50,
  "suspicion": 20,
  "clue_flags": [],
  "weak_spots": [],
  "recent_history": []
}
```

## Формат ответа

```json
{
  "npc_text": "The key was on the workbench, right where I left it. Then it was gone.",
  "emotion": "nervous",
  "trust_delta": 5,
  "suspicion_delta": 0,
  "clue_flags": ["key_on_workbench"],
  "grammar_note": "",
  "weak_spots": [],
  "off_topic": false,
  "ending": ""
}
```

## Улики и финалы Этапа 4

`clue_flags` (4 улики):

- `key_on_workbench` — ключ лежал на верстаке;
- `apprentice_visit` — подмастерье Марк заходил в кузницу;
- `debt_motive` — у Марка были долги;
- `button_found` — пуговица у двери.

`ending` (4 финала):

- `solved_true` — игрок назвал Марка при наличии улик;
- `solved_false_suspect` — игрок поверил в незнакомца или обвинил Томаса без улик;
- `wrong_arrest` — Томас ложно признался под давлением (`suspicion >= 65` и требование ареста);
- `walkout` — Томас прекращает допрос (`suspicion >= 80`).

Пустая строка `""` в `ending` означает, что игра продолжается.
