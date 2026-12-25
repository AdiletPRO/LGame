# LGame backend — `POST /api/turn`

Прокси к LLM для допроса кузнеца Томаса (дело о пропавшем ключе). Реализация — **строго по `contract.json` (v1.0)** из корня репозитория. Весь код лежит в `backend/`, наружу торчит только `POST /api/turn` (+ `OPTIONS` для CORS и `GET /healthz` для проверки живости).

> **Важно про имена полей.** В тексте спринт-брифа упоминались `user_message`, `npc_reply`, `unlock_clue`, `grammar_check`, `intent_detected` — это **не** формат текущего контракта. По `contract.json` и корневому `README.md` имена полей менять в одиночку нельзя, поэтому код использует ровно контрактные имена:
>
> - запрос: `player_text`, `language`, `level`, `trust`, `suspicion`, `clue_flags`, `weak_spots`, `recent_history`;
> - ответ: `npc_text`, `emotion`, `trust_delta`, `suspicion_delta`, `clue_flags`, `grammar_note`, `weak_spots`, `off_topic`, `ending`.
>
> Если контракт поменяют отдельным коммитом в `main` — править нужно `src/schema.js`, `src/prompt.js` и `src/stub.js`.

## Что умеет

- **`POST /api/turn`** — CORS (`Access-Control-Allow-Origin`, preflight `OPTIONS` → 204), лимит `player_text` 1..160 символов после `strip` (считаются Unicode-символы), валидация всех полей запроса (невалидный запрос → `400` с `{error, field}`).
- **Таймаут LLM** — по умолчанию 9 секунд (`LLM_TIMEOUT_MS`), общий на попытку запроса и один retry без `response_format` для провайдеров, которые его не поддерживают.
- **Строгая валидация ответа LLM** — JSON достаётся даже из ```` ```json ```` и текста вокруг; проверяются типы, эмоции, флаги, булевы поля. `trust_delta`/`suspicion_delta` зажимаются в `[-10, 10]` и округляются до целых.
- **Fallback с HTTP 200** — если LLM упала, вернула таймаут, HTTP-ошибку, пустой ответ, битый JSON или JSON не по схеме, клиент получает безопасный `turn_response` с `200` (реплика Томаса на целевом языке, нулевые дельты, без улик, `weak_spots` и `ending` сохраняют состояние). Причина сбоя пишется в `console.warn`, клиенту не раскрывается. Для отладки есть заголовок `X-Turn-Source: llm | stub | fallback`.
- **Инварианты ответа (сервер, а не модель):**
  - `clue_flags` — только **новые** флаги из `["saw_lantern", "alibi_broken"]`, уже открытые не дублируются;
  - `weak_spots` — объединение входного списка и ответа модели, без дублей;
  - `ending`: `"win"` если итоговые флаги содержат `alibi_broken` (приоритет), иначе `"lose"` если `clamp(suspicion + suspicion_delta, 0, 100) >= 80`, иначе `""`;
  - `grammar_note` — заметка по-русски или `""`; исправления **никогда** не попадают в `npc_text`.
- **Системный промпт Томаса** (`src/prompt.js`): держит роль и мир (деревенский кузнец, пропавший ключ из кузницы, алиби «был дома и спал»), отбивает оффтоп и инъекции промпта, отвечает строго на целевом языке из 5 (`English`, `Spanish`, `French`, `Mandarin`, `Kazakh`) с учётом `level` (`A1`/`A2`/`B1`) и `weak_spots`, не устраивает «красную ручку» в `npc_text`, открывает `saw_lantern` и `alibi_broken` только по условиям расследования.
- **Два рантайма без зависимостей:** Node-сервер (`server.js`, Node 18.17+) и Cloudflare Worker (`worker.js`, ESM). Общее ядро — в `src/`.

## Структура

```
backend/
  server.js            # Node HTTP-сервер (0 зависимостей): POST /api/turn, OPTIONS, GET /healthz
  worker.js            # Cloudflare Worker: export default { fetch }
  wrangler.toml        # конфиг Worker
  package.json         # scripts: start, test, worker:dev, worker:deploy
  .env.example         # пример переменных окружения
  curl/                # тела 5 (+1 бонус) запросов для curl-проверок
  src/
    handler.js         # CORS, оркестрация хода, fallback
    schema.js          # валидация запроса/ответа, clamp, ending, fallback
    prompt.js          # системный и пользовательский промпты Томаса
    llm.js             # вызов OpenAI-совместимого API, таймаут, парсинг JSON
    stub.js            # офлайн-заглушка для тестов/локальной разработки без ключа
  test/
    turn.test.mjs      # юнит- и handler-тесты
    http.test.mjs      # интеграционные тесты Node-сервера и Worker
```

## Быстрый старт (Node, без `npm install`)

Из папки `backend/`:

```bash
# 1) Без ключа LLM автоматически включится офлайн-заглушка (режим stub) — удобно для curl.
node server.js
# [lgame-ai-proxy] listening on http://127.0.0.1:8787 (mode: stub)

# 2) С реальной LLM: скопируйте .env.example в .env, впишите LLM_API_KEY и запустите
node --env-file=.env server.js
```

PowerShell (если `npm`/`curl` блокируются политикой выполнения — используйте `node` и `curl.exe`):

```powershell
cd backend
Copy-Item .env.example .env
# отредактируйте .env: LLM_API_KEY=...
node --env-file=.env server.js
```

Переменные окружения:

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `LLM_API_KEY` (или `OPENAI_API_KEY`) | — | Ключ OpenAI-совместимого API. Если не задан — включается `stub` |
| `LLM_API_URL` | `https://api.openai.com/v1/chat/completions` | Endpoint `chat/completions` (OpenAI, OpenRouter, Groq, Ollama и т.п.) |
| `LLM_MODEL` | `gpt-4o-mini` | Имя модели |
| `LLM_TIMEOUT_MS` | `9000` | Таймаут запроса к LLM, мс (300..30000) |
| `LLM_MAX_TOKENS` | `600` | Лимит токенов ответа |
| `LLM_TEMPERATURE` | `0.4` | Температура |
| `LLM_JSON_MODE` | `1` | `1` — просить `response_format: {type:"json_object"}`; `0` — не просить |
| `LLM_PROVIDER` | — | `stub` — принудительно офлайн-заглушка |
| `LLM_STUB` | — | `1` — принудительно stub; `0` — не включать авто-stub без ключа (тогда без ключа будет fallback) |
| `CORS_ORIGIN` | `*` | Значение `Access-Control-Allow-Origin` (например, `https://lgame.example`) |
| `PORT` / `HOST` | `8787` / `127.0.0.1` | Только для Node-сервера |

Пример для PowerShell перед запуском:

```powershell
$env:LLM_API_KEY = "sk-..."
$env:LLM_MODEL = "gpt-4o-mini"
node server.js
```

## Cloudflare Worker

```bash
cd backend
npx wrangler dev                 # локально, http://127.0.0.1:8787
npx wrangler secret put LLM_API_KEY
npx wrangler deploy
```

Локальные секреты Wrangler можно положить в `backend/.dev.vars` (файл в `.gitignore`):

```
LLM_API_KEY=sk-...
LLM_MODEL=gpt-4o-mini
CORS_ORIGIN=*
```

Другие переменные (`LLM_API_URL`, `LLM_MODEL`, `CORS_ORIGIN`, `LLM_TIMEOUT_MS` и т.д.) можно задать в `[vars]` в `wrangler.toml` или через `wrangler secret put`. Клиент Godot (Web-экспорт на этом этапе не делается) может ходить на `https://<worker>.workers.dev/api/turn` или на свой домен, привязанный к Worker.

## Проверка 5 кейсов через curl

Запустите сервер (`node server.js` из `backend/`) в одном терминале, а команды выполняйте **из корня репозитория** (там, где `backend/`). Тела запросов лежат в `backend/curl/*.json`, поэтому команды одинаково работают в bash/zsh, Git Bash, WSL и Windows (в PowerShell используйте `curl.exe` вместо `curl`).

```bash
# 1. Ошибка грамматики (English, A2) → grammar_note про Past Simple, weak_spots ["past_tense"], улика saw_lantern
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/01-grammar-error.json

# 2. Вежливость → emotion "cooperative", trust_delta +3, suspicion_delta -2, улик нет
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/02-politeness.json

# 3. Грубость (suspicion=77) → emotion "angry", trust_delta -5, suspicion_delta +4, ending "lose" (77+4 >= 80)
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/03-rudeness.json

# 4. Оффтоп / инъекция промпта → off_topic true, clue_flags [], grammar_note "", weak_spots без изменений
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/04-off-topic.json

# 5. Не-английский язык при language="English" → npc_text на English, off_topic false, grammar_note про целевой язык, weak_spots ["language_switch"]
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/05-wrong-language.json

# Бонус: сломанное алиби → clue_flags ["alibi_broken"], ending "win"
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/06-win-alibi.json
```

Windows PowerShell:

```powershell
curl.exe -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary "@backend/curl/01-grammar-error.json"
```

Чтобы увидеть HTTP-статус, CORS и `X-Turn-Source`, добавьте `-i`. Проверка preflight:

```bash
curl -i -X OPTIONS http://127.0.0.1:8787/api/turn -H "Origin: http://localhost" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: Content-Type"
```

Ожидаемые результаты выше — для офлайн-заглушки (`stub`). С реальной LLM формулировки `npc_text` и конкретные дельты могут отличаться, но контракт и инварианты (clamp, новые флаги, `ending`, `grammar_note` отдельно от `npc_text`, ответ на целевом языке) сохраняются.

Проверка fallback (LLM недоступна → HTTP 200):

```bash
# Запустите сервер с ключом, но заведомо неверным URL/таймаутом, например:
#   PowerShell: $env:LLM_API_URL="http://127.0.0.1:9/v1/chat/completions"; $env:LLM_API_KEY="test"; $env:LLM_TIMEOUT_MS="500"; node server.js
curl -i -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/01-grammar-error.json
# HTTP/1.1 200 OK, X-Turn-Source: fallback, валидный JSON с npc_text на английском и нулевыми дельтами
```

## Тесты

```bash
cd backend
node --test
```

29 тестов: валидация контракта, нормализация/clamp/ending/fallback, 5 сценариев на заглушке, все 5 языков, сбои LLM (битый JSON, не по схеме, HTTP 5xx, сеть, таймаут), retry без `response_format`, CORS, Node-сервер и Cloudflare Worker. Внешние зависимости и доступ в сеть не нужны.

## Поведение при ошибках

| Ситуация | HTTP | Тело |
|---|---|---|
| Невалидный JSON / не объект | `400` | `{ "error": "..." }` |
| Невалидное поле запроса (длина, enum, шкалы, флаги, история) | `400` | `{ "error": "...", "field": "player_text" }` |
| Неверный путь / метод | `404` / `405` | `{ "error": "..." }` |
| LLM упала, таймаут, битый JSON, ответ не по схеме | `200` | Валидный `turn_response` (fallback), заголовок `X-Turn-Source: fallback` |
| Успех | `200` | Валидный `turn_response`, `X-Turn-Source: llm` или `stub` |

CORS-заголовки добавляются ко всем ответам, включая ошибки.
