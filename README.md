# LGame — 2.5D-детектив с обучением языку через диалоги с NPC

Команда: AdiletPRO (@AdiletPRO), Aibar518 (@Aibar518).
GitHub организации/тима `LGame` нет — это репозиторий `AdiletPRO/LGame`, второй участник добавлен коллаборатором.

## Ветки

| Ветка | Что там | Кто |
|---|---|---|
| `main` | `contract.json` — общий контракт, этот README | оба |
| `feat/godot-ui` | `godot/` — клиент на Godot 4 | Godot-разработчик |
| `feat/godot-3d` | 3D-база в том же `godot/`: модель детектива, карта деревни, `scenes/world/World.tscn` | Godot-разработчик |

Правила спринта:

1. Имена полей из `contract.json` не менять в одиночку: правка контракта — отдельным коммитом на `main`, обе стороны pulling-ят её.
2. Бэкенд реализует только `POST /api/turn` по `contract.json`. Экспорт в Web на этом этапе не делается.
3. Клиент до готовности бэкенда работает на моке: `ApiClient.USE_MOCK = true` → `godot/data/mock.json`.

## Запуск клиента

Открыть `godot/project.godot` в Godot 4.x и нажать Play (F5).
Сначала выбор языка и уровня (A1–B1), затем «Начать допрос». Победа — флаг `alibi_broken`, провал — `suspicion >= 80`.

Подробности по шагам и устройству клиента — в `godot/README.md` (на ветке `feat/godot-ui`).
