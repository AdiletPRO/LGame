# LGame — клиент Godot 4 (ветка feat/godot-ui)

Общий контракт API — в корневом `../contract.json`. Имена полей оттуда не переименовывать:
`player_text, language, level, trust, suspicion, clue_flags, weak_spots, recent_history` (запрос) и
`npc_text, emotion, trust_delta, suspicion_delta, clue_flags, grammar_note, weak_spots, off_topic, ending` (ответ).

## Запуск

1. Открыть `project.godot` в Godot 4.x, Play (F5). Главная сцена — `scenes/world/World.tscn`: вы сразу в 3D-деревне (карта и модель построены в редакторе, `@tool`).
2. WASD — движение, Shift — бег, клик — захват камеры. Подойти к NPC у места преступления (знак «!») и нажать **E** — откроется допрос (`scenes/Main.tscn`); кнопка «← В деревню» или Esc возвращает в мир на то же место.
3. В диалоге: выбрать язык (`English/Spanish/French/Mandarin/Kazakh`) и уровень (`A1/A2/B1`) → «Начать допрос», задавать вопросы (до 160 символов). За 4 хода на моке проходится весь цикл до победы.

Проверка без редактора (нужен только бинарь godot):

```bash
godot --headless --path . res://tests/SmokeTest.tscn   # SMOKE_OK в конце
```

## Структура Main.tscn

```
Main (Control, scripts/main.gd)
├─ ParallaxBackground          # 2.5D-фон: 3 ParallaxLayer (Far 0.15 / Mid 0.45 / Near 0.80),
│                              # сейчас ColorRect-заглушки; арт кладётся спрайтами вместо ColorRect
├─ UI (MarginContainer)
│  └─ RootVBox (VBoxContainer)
│     ├─ SetupPanel           # выбор языка (LanguageOption) и уровня (LevelOption), StartButton
│     └─ GamePanel (VBoxContainer)
│        ├─ TopBar            # NpcNameLabel и EmotionLabel (neutral/nervous/angry/cooperative)
│        ├─ StatsBox          # TrustBar/TrustLabel и SuspicionBar/SuspicionLabel (ProgressBar 0..100)
│        ├─ Body (HBoxContainer)
│        │  ├─ LeftBox        # NpcPortrait — живой 3D-портрет: SubViewport с моделью (scripts/npc_portrait_3d.gd), эмоция = поза
│        │  │                 # и NpcReplyLabel (RichTextLabel, реплика NPC)
│        │  └─ Notebook (TabContainer)
│        │     ├─ CluesTab → ClueList            # вкладка «Улики»
│        │     └─ WeakSpotsTab → WeakSpotsList   # вкладка «Заметки по речи»
│        ├─ InputRow          # PlayerInput (LineEdit, max_length=160), CharCountLabel "0/160", SendButton
│        └─ StatusLabel       # ошибки сети, grammar_note, off_topic, подсказки
└─ EndOverlay (PanelContainer, скрыт)  # EndTitleLabel/EndTextLabel + RestartButton: победа (alibi_broken) / провал (suspicion >= 80)
```

Все узлы, к которым обращается `main.gd`, помечены `unique_name_in_owner` и доступны как `%SendButton` и т.д. Новые узлы в редакторе — помечать так же.

## Логика: Autoload GameState (`scripts/GameState.gd`)

- State Machine `Phase {SETUP, PLAYING, WIN, LOSE}`, старт: trust=50, suspicion=20.
- `build_request()` собирает ровно `turn_request` из контракта; `apply_response()` применяет `trust_delta/suspicion_delta` с clamp ±10 за ход и clamp шкал 0..100.
- `clue_flags` и `weak_spots` мержятся без дублей, мусорные флаги вне списка контракта отбрасываются.
- `recent_history` — строго последние 6 реплик `{role, text}` (пары player→npc), старые срезаются.
- Концовки: серверные `solved_true` → WIN; `solved_false_suspect`/`wrong_arrest`/`walkout` → LOSE (сырое значение лежит в `last_ending`, по нему `main.gd` показывает разные тексты); локально также `alibi_broken` → WIN и `suspicion >= 80` → LOSE. Флаги живого кейса: `key_on_workbench`, `apprentice_visit`, `debt_motive`, `button_found` (legacy `saw_lantern`/`alibi_broken` клиент принимает для мока).
- Сигналы: `state_changed`, `game_over(ending)`.

## Сеть и мок: Autoload ApiClient (`scripts/ApiClient.gd`)

- Живой транспорт — дословная копия пакета партнёра `scripts/api_client.gd` (`TurnApiClient extends HTTPRequest`, `send_turn(player_text, state)`, сигналы `turn_received`/`request_failed`; таймаут поднят с 20 до 35 c — сервер с фолбэком двух LLM-моделей отвечает до ~25 c). Автолоад-обёртка переводит его сигналы в наши (`turn_failed`, `busy_changed`) и выставляет `api_url` на боевой `https://lgame-ai-proxy.simajbar65.workers.dev/api/turn`. Ответ применяет только `GameState.apply_response()` — `apply_turn_to_state()` партнёра не вызываем, иначе дельты применятся дважды.
- `USE_MOCK = false` (дефолт) → живой сервер (ответ LLM ~2–10 c, кнопка всё это время заблокирована). `USE_MOCK = true` → читает `res://data/mock.json`, кейс по номеру хода, задержка 0.6 c имитирует сеть. Флаг — переменная автолоада, тест ставит его сам.
- Пока идёт запрос: `busy_changed(true)` → `main.gd` блокирует `SendButton` («Ждём ответ…») и `PlayerInput.editable=false`; повторный `send_turn` при busy игнорируется.
- Ошибки (нет сети, HTTP ≠ 2xx, не-JSON, нет `npc_text`) → сигнал `turn_failed(message)`; текст вопроса в поле ввода сохраняется.

## Mock (`data/mock.json`): 4 кейса по порядку ходов

| turn_index | id | Что демонстрирует |
|---|---|---|
| 0 | `normal` | обычный ответ, emotion=nervous, +флаг `saw_lantern` |
| 1 | `grammar_error` | `grammar_note` игроку + запись в `weak_spots` |
| 2 | `off_topic` | `off_topic=true`, emotion=angry, реплика «не по делу» |
| 3 | `final` | +флаг `alibi_broken`, `ending="win"` → экран победы |

## Что не сделано на этом этапе (осознанно)

- Экспорта в Web нет, тяжёлых плагинов нет — только встроенные узлы Godot 4.
- Фон диалога — цветные заглушки вместо арта; портрет NPC уже живой 3D (SubViewport в `NpcPortrait`, поза по `emotion`); параллакс-фон на месте.
- Бэкенд подключён: живой `POST /api/turn` партнёра (кейс кузнеца, 4 концовки) — см. раздел выше. `main.gd` ходит в наш `GameState.build_request()` → `ApiClient.send_turn(request)`; партнёрский `state`-dict из егоREADME у нас не используется, состояние хранит `GameState`.

## 3D-база (ветка feat/godot-3d): модель детектива и карта деревни

Главная сцена игры — `scenes/world/World.tscn` (3D-мир); диалог `Main.tscn` открывается из мира по E у NPC.
(F6 в редакторе, либо `godot --path . res://scenes/world/World.tscn`):

- **Модель детектива** — `scenes/character/Detective.tscn` + `scripts/character/detective_model.gd`:
  лоу-поли примитивы по референс-листу (тренч, федора с лентой, жилет/галстук, ремень с бейджем,
  кобура, рация, блокнот, беспалые перчатки), A-pose, пивоты `ShoulderL/R` и `Head` для анимаций.
  Честно про происхождение: Blender на машине сборки не запускался (битые soname библиотек:
  `libopenjph.so.0.33`, `libjxl.so.0.13`…), поэтому модель собрана процедурно средствами Godot,
  а не импортированным `.glb`. Позже на рабочем Blender её можно пересобрать как `.glb`
  с теми же именами пивотов и заменить меш внутри `Detective.tscn` — контроллер не изменится.
- **Карта** — `scenes/world/Village.tscn` + `scripts/world/village_builder.gd`: участок полиции
  с машиной, магазин, дома, усадьба на холме, амбар с трактором, река с мостом, место
  преступления у леса (жёлтая лента, маркеры улик, фонарь), колодец, ~70 деревьев, заборы.
  У зданий и земли есть коллайдеры; правки позиций/размеров — параметрами в `_build_map()`/`_build_building()`.
- **Управление**: WASD — движение (W — от камеры), Shift — бег, клик по окну — захват мыши,
  движение мыши/Q/R — поворот камеры (SpringArm не даёт ей уйти в здания). У NPC у места
  преступления (знак «!») появляется HUD-подсказка «E — допросить NPC»; сама связь с диалогом
  `Main.tscn` — следующий шаг (хук в `scripts/world/npc_placeholder.gd`).
- **NPC** — тот же `Detective.tscn` с `is_player=false` и другой расцветкой (экспорты `coat_color/hat_color` в `detective_player.gd`).
- **Портрет в диалоге** — тот же NPC живёт на экране допроса: `scripts/npc_portrait_3d.gd` (узел `NpcPortrait` в `Main.tscn`) рендерит модель в `SubViewport` и по `emotion` меняет позу (руки, кивок головы, покачивание).

Проверка без редактора:

```bash
godot --headless --path . res://tests/WorldSmokeTest.tscn   # WORLD_SMOKE_OK
```
