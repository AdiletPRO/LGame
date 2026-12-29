extends Node
## Дымовой тест без редактора:
##   godot --headless --path . res://tests/SmokeTest.tscn
## Проверяет clamp, дедуп clue_flags/weak_spots, обрезку recent_history
## и полный mock-цикл (4 хода) до концовки win.

var _failures: Array[String] = []


func _ready() -> void:
	_run()


func _check(condition: bool, message: String) -> void:
	if condition:
		print("PASS: ", message)
	else:
		_failures.append(message)
		printerr("FAIL: ", message)


func _run() -> void:
	ApiClient.USE_MOCK = true ## тест ниже гоняет офлайн-мок, продовый дефолт — живой сервер
	_check(not GameState.start_game("Klingon", "A1"), "start_game отклоняет язык вне contract.json")

	_check(GameState.start_game("Spanish", "B1"), "start_game Spanish/B1")
	var req: Dictionary = GameState.build_request("  Где вы были в 21:00?  ")
	for key: String in ["player_text", "language", "level", "trust", "suspicion", "clue_flags", "weak_spots", "recent_history"]:
		_check(req.has(key), "build_request содержит %s" % key)
	_check(str(req["player_text"]) == "Где вы были в 21:00?", "player_text обрезан по краям")

	GameState.apply_response("q1", {
		"npc_text": "a1", "emotion": "neutral",
		"trust_delta": 999, "suspicion_delta": -999,
		"clue_flags": ["saw_lantern", "saw_lantern", "bogus"],
		"weak_spots": ["w1", "w1", "", "  w2  "],
		"grammar_note": "", "off_topic": false, "ending": "",
	})
	_check(GameState.trust == 60, "trust clamp +10: 50 -> 60 (факт %d)" % GameState.trust)
	_check(GameState.suspicion == 10, "suspicion clamp -10: 20 -> 10 (факт %d)" % GameState.suspicion)
	_check(str(GameState.clue_flags) == str(["saw_lantern"]), "clue_flags без дублей и без bogus: %s" % str(GameState.clue_flags))
	_check(str(GameState.weak_spots) == str(["w1", "w2"]), "weak_spots без дублей: %s" % str(GameState.weak_spots))

	for i: int in range(9):
		GameState.apply_response("q%d" % i, {
			"npc_text": "a%d" % i, "emotion": "neutral",
			"trust_delta": 0, "suspicion_delta": 0,
			"clue_flags": [], "weak_spots": [], "grammar_note": "", "off_topic": false, "ending": "",
		})
	_check(GameState.recent_history.size() == GameState.HISTORY_LIMIT, "recent_history обрезан до 6 (факт %d)" % GameState.recent_history.size())

	GameState.start_game("French", "A2")
	GameState.suspicion = 75
	GameState.apply_response("q", {
		"npc_text": "x", "emotion": "angry", "trust_delta": 0, "suspicion_delta": 5,
		"clue_flags": [], "weak_spots": [], "grammar_note": "", "off_topic": false, "ending": "",
	})
	_check(GameState.suspicion == 80 and GameState.phase == GameState.Phase.LOSE, "suspicion >= 80 -> lose")

	# Живые флаги/концовки бэкенда (кейс кузнеца).
	GameState.start_game("English", "A2")
	GameState.apply_response("q", {
		"npc_text": "x", "emotion": "nervous", "trust_delta": 5, "suspicion_delta": 0,
		"clue_flags": ["key_on_workbench"], "weak_spots": [], "grammar_note": "", "off_topic": false, "ending": "solved_true",
	})
	_check("key_on_workbench" in GameState.clue_flags and GameState.phase == GameState.Phase.WIN and GameState.last_ending == "solved_true", "solved_true -> win, флаг кузнеца принят")
	GameState.start_game("English", "A2")
	GameState.apply_response("q", {
		"npc_text": "x", "emotion": "angry", "trust_delta": 0, "suspicion_delta": 0,
		"clue_flags": [], "weak_spots": [], "grammar_note": "", "off_topic": false, "ending": "wrong_arrest",
	})
	_check(GameState.phase == GameState.Phase.LOSE and GameState.last_ending == "wrong_arrest", "wrong_arrest -> lose")

	# Полный mock-цикл до победы.
	_check(GameState.start_game("English", "A1"), "start_game English/A1 для mock-цикла")
	var expected_clues: Array = [["saw_lantern"], [], [], ["alibi_broken"]]
	for turn: int in range(4):
		var player_text: String = "question %d" % turn
		ApiClient.send_turn(GameState.build_request(player_text))
		_check(ApiClient.is_busy(), "ход %d: ApiClient занят, кнопка заблокирована busy_changed" % turn)
		var response: Dictionary = await ApiClient.turn_received
		_check(not ApiClient.is_busy(), "ход %d: busy снят после ответа" % turn)
		_check(response.get("clue_flags", []) == expected_clues[turn], "ход %d: clue_flags=%s" % [turn, str(response.get("clue_flags"))])
		if turn == 1:
			_check(str(response.get("grammar_note", "")) != "", "ход 1 (grammar): есть grammar_note")
		if turn == 2:
			_check(bool(response.get("off_topic", false)), "ход 2 (off_topic): off_topic=true")
		GameState.apply_response(player_text, response)

	_check("alibi_broken" in GameState.clue_flags, "после хода 3 есть alibi_broken")
	_check(GameState.phase == GameState.Phase.WIN, "alibi_broken -> win")
	_check(GameState.recent_history.size() == 6, "история после 4 ходов снова обрезана до 6")

	if _failures.is_empty():
		print("SMOKE_OK")
		get_tree().quit(0)
	else:
		printerr("SMOKE_FAILED: %d проверок" % _failures.size())
		get_tree().quit(1)
