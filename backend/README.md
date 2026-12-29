# LGame backend — `POST /api/turn`

Прокси к LLM для допроса кузнеца Томаса (дело «Пропавший ключ от кузницы»). Формат запроса/ответа — **строго по `contract.json` (v1.0)** из корня репозитория; данные дела и механика Этапа 3 лежат в `backend/cases/blacksmith.json` и `src/`. Весь код лежит в `backend/`, наружу торчит только `POST /api/turn` (+ `OPTIONS` для CORS и `GET /healthz` для проверки живости).

> **Важно про имена полей.** В тексте спринт-брифа упоминались `user_message`, `npc_reply`, `unlock_clue`, `grammar_check`, `intent_detected` — это **не** формат текущего контракта. По `contract.json` и корневому `README.md` имена полей менять в одиночку нельзя, поэтому код использует ровно контрактные имена:
>
> - запрос: `player_text`, `language`, `level`, `trust`, `suspicion`, `clue_flags`, `weak_spots`, `recent_history`;
> - ответ: `npc_text`, `emotion`, `trust_delta`, `suspicion_delta`, `clue_flags`, `grammar_note`, `weak_spots`, `off_topic`, `ending`.
>
> Если контракт поменяют отдельным коммитом в `main` — править нужно `src/schema.js`, `src/prompt.js` и `src/stub.js`.

## Что умеет

- **`POST /api/turn`** — CORS (`Access-Control-Allow-Origin`, preflight `OPTIONS` → 204), лимит `player_text` 1..160 символов после `strip` (считаются Unicode-символы), валидация всех полей запроса (невалидный запрос → `400` с `{error, field}`).
- **LLM: Gemini или OpenAI-совместимый API** — Google Gemini (`generateContent`, основная модель по умолчанию `gemini-3.6-flash`, запасная `gemini-3.5-flash-lite`) и любой OpenAI-совместимый `chat/completions` (OpenAI, OpenRouter, Groq, Ollama и т.п.). В запрос передаются `language`, `level`, `player_text`, состояние (`trust`, `suspicion`, `clue_flags`, `weak_spots`) и `recent_history`. Ключ и провайдер определяются автоматически (см. таблицу переменных).
- **Запасная модель Gemini** — сначала запрос идёт в `GEMINI_MODEL`; при любой ошибке (404, 429, 5xx, сеть, таймаут, пустой ответ, битый JSON) автоматически выполняется повторный запрос к `GEMINI_FALLBACK_MODEL` с коротким логом в консоль. Если и запасная модель не ответила — откат в `stub` (HTTP 200). Если `GEMINI_FALLBACK_MODEL` совпадает с основной, повтор не делается.
- **Подробный лог сетевого сбоя Gemini** — при ошибке `fetch` в консоль пишется строка вида `[turn] gemini fetch failed: model=... | url=... | err.message=... | err.cause.code=... | err.cause.message=... | err.cause.errno=...`. URL выводится без query/hash и без userinfo, API-ключ и его возможные вхождения в тексте ошибки маскируются `[redacted]`.
- **Полная ошибка запасной модели** — при сбое `GEMINI_FALLBACK_MODEL` в консоль отдельной строкой выводится `[turn] gemini fallback model <id> failed: <полный текст ошибки и cause>` без обрезки (`...`); ключи по-прежнему маскируются. Короткие строки для основной модели и итоговый `falling back to stub` остаются краткими.
- **Таймаут LLM** — по умолчанию 9 секунд (`LLM_TIMEOUT_MS`) на одну попытку; для Gemini таймаут основной модели запускает повтор на запасной (итого не дольше ~2× таймаута). Для OpenAI-совместимых провайдеров делается один retry без `response_format`, если провайдер ответил `400/422` на `response_format`.
- **Строгая валидация ответа LLM** — JSON достаётся даже из ```` ```json ```` и текста вокруг; проверяются типы, эмоции, флаги, булевы поля. `trust_delta`/`suspicion_delta` ответа LLM зажимаются в `[-10, 10]` и округляются до целых (stub-сценарий отдаёт сюжетные дельты до `+15`/`+20`; клиент по контракту всё равно зажимает их в `[-10, 10]`).
- **Автоматический откат в stub с HTTP 200** — если ключа нет, либо LLM вернула таймаут, HTTP-ошибку (429, 5xx и т.д.), пустой ответ, битый JSON или JSON не по схеме, запрос обслуживает офлайн-заглушка `src/stub.js` (реплика Томаса на целевом языке, корректные дельты, улики, `weak_spots`, `ending`). Причина сбоя коротко пишется в `console.warn` (ключ API маскируется), клиенту не раскрывается. Для отладки есть заголовок `X-Turn-Source: llm | stub | stub-fallback | fallback`.
- **Инварианты ответа (сервер, а не модель):**
  - `clue_flags` — только **новые** флаги из `["key_on_workbench", "apprentice_visit", "debt_motive", "button_found"]`, уже открытые не дублируются; для обратной совместимости по-прежнему принимаются legacy-флаги `saw_lantern` и `alibi_broken` из `contract.json` v1.0;
  - `weak_spots` — объединение входного списка и ответа модели, без дублей;
  - `ending`: сервер считает сам (поле `ending` от модели игнорируется) по правилам Этапа 3 — `solved_true`, `solved_false_suspect`, `wrong_arrest`, `walkout`; для старых запросов с legacy-флагами сохранены `win` (`alibi_broken`) и `lose` (`suspicion >= 80` только с legacy-флагами);
  - `grammar_note` — заметка по-русски или `""`; исправления **никогда** не попадают в `npc_text`.
- **Системный промпт Томаса** (`src/prompt.js`): целиком строится из `cases/blacksmith.json` (персонажи, места, предметы, факты, улики, ложный след, финалы); запрещает выдумывать сущности вне JSON, отбивает оффтоп (`off_topic: true` + мягкий возврат к допросу) и инъекции промпта, отвечает строго на целевом языке из 5 (`English`, `Spanish`, `French`, `Mandarin`, `Kazakh`) с учётом `level` (`A1`–`C1`) и `weak_spots`, не устраивает «красную ручку» в `npc_text`, выдаёт `grammar_note` кратко и только при реальной ошибке игрока.
- **Два рантайма без зависимостей:** Node-сервер (`server.js`, Node 18.20+) и Cloudflare Worker (`worker.js`, ESM). Общее ядро — в `src/`. JSON дела импортируется через `import ... with { type: "json" }` (без `fs`), поэтому ядро работает и в Worker без `nodejs_compat`; синтаксис `with` требует Node ≥ 18.20.

## Дело «Пропавший ключ от кузницы» (Этап 3)

- **Факты:** ключ пропал с верстака; его взял подмастерье Марк из-за долгов и обронил пуговицу у двери кузницы. Томас покрывает Марка и сначала врёт, что был дома.
- **Улики (`clue_flags`):** `key_on_workbench` (ключ лежал на верстаке), `apprentice_visit` (Марк заходил в кузницу), `debt_motive` (долги Марка), `button_found` (пуговица у двери).
- **Ложный след:** `false_stranger_story` — Томас врёт про «незнакомца в чёрном плаще», только если `suspicion >= 55` и улика `apprentice_visit` ещё не открыта.
- **Финалы (`ending`):**
  - `solved_true` — игрок назвал Марка при наличии улик (`apprentice_visit` + `button_found`) или `debt_motive` (приоритет выше остальных);
  - `walkout` — `clamp(suspicion + suspicion_delta, 0, 100) >= 80` (или исходное `suspicion >= 80`);
  - `wrong_arrest` — `suspicion >= 65` и игрок требует ареста;
  - `solved_false_suspect` — игрок поверил в ложный след (незнакомец) или обвинил Томаса без улик.
- **Уровни языка:** `A1`, `A2`, `B1`, `B2`, `C1` — длина, лексика и грамматика реплик NPC соответствуют выбранному уровню.
- **Совместимость:** `contract.json` не изменялся; поля запроса/ответа и старые значения (`saw_lantern`, `alibi_broken`, `win`, `lose`) по-прежнему принимаются/возвращаются для legacy-запросов. Godot-клиент, присылающий старые флаги, продолжает работать (но новые финалы `solved_true` и др. он увидит только после обновления `GameState.gd` на стороне Godot).

### Stub-режим (`LLM_PROVIDER=stub`)

Офлайн-заглушка `src/stub.js` работает по сценарию из `cases/blacksmith.json` (без учёта регистра, русские и английские ключевые слова):

- «верстак / workbench / key / где ключ» → `key_on_workbench`, `emotion: "nervous"`, `trust_delta: +5`;
- «кто был / вечер / помощник / подмастерье / mark / apprentice» → `apprentice_visit`, `emotion: "neutral"`, `trust_delta: +10`;
- «долг / деньги / стража / debt / guard / money» → `debt_motive`, `emotion: "worried"`, `trust_delta: +10`;
- «пуговица / куртка / ткань / button / coat» → `button_found`, `emotion: "shocked"`, `trust_delta: +15`;
- агрессия/обвинения («вор / украл / арест / thief / stole / arrest / liar») → `emotion: "angry"`, `suspicion_delta: +20`; при `suspicion >= 55` и закрытой `apprentice_visit` Томас вбрасывает ложный след про незнакомца в чёрном плаще (`false_stranger_story`);
- финалы: `solved_true` (Марк + улики), `wrong_arrest` (`suspicion >= 65` + требование ареста), `walkout` (`suspicion >= 80`), `solved_false_suspect` (вера в незнакомца или обвинение Томаса без улик);
- простые ошибки (`didnt`, `he have`, `i goes` и т. п.) дают короткий `grammar_note` и тег в `weak_spots`;
- уже открытые `clue_flags` из запроса не дублируются и не сбрасываются — в ответе только новые флаги.

## Структура

```
backend/
  server.js            # Node HTTP-сервер (0 зависимостей): POST /api/turn, OPTIONS, GET /healthz
  worker.js            # Cloudflare Worker: export default { fetch }
  wrangler.toml        # конфиг Worker
  package.json         # scripts: start, test, worker:dev, worker:deploy
  .env.example         # пример переменных окружения
  .dev.vars.example    # пример для wrangler dev (.dev.vars в .gitignore)
  cases/
    blacksmith.json    # данные дела Этапа 3: факты, персонажи, улики, ложный след, финалы
  curl/                # тела 5 (+4 бонусных) запросов для curl-проверок
  src/
    handler.js         # CORS, оркестрация хода, откат в stub
    case.js            # загрузка JSON дела и условие ложного следа
    schema.js          # валидация запроса/ответа, clamp, финалы, fallback
    prompt.js          # системный и пользовательский промпты Томаса из JSON дела
    llm.js             # Gemini / OpenAI-совместимый вызов, таймаут, парсинг JSON
    stub.js            # офлайн-заглушка для тестов/локальной разработки и отката
  test/
    turn.test.mjs      # юнит- и handler-тесты
    http.test.mjs      # интеграционные тесты Node-сервера и Worker
```

## Быстрый старт (Node, без `npm install`)

Из папки `backend/`:

```bash
# 1) Без ключа LLM автоматически включится офлайн-заглушка (режим stub) — удобно для curl.
node server.js
# [lgame-ai-proxy] LLM: stub — no API key
# [lgame-ai-proxy] listening on http://127.0.0.1:8787

# 2) С реальной LLM: скопируйте .env.example в .env, впишите ключ и запустите.
#    server.js сам подгружает backend/.env (переменные из shell имеют приоритет).
node server.js
# [lgame-ai-proxy] LLM: gemini (gemini-3.6-flash) [fallback: gemini-3.5-flash-lite] | backend/.env loaded
```

PowerShell (если `npm`/`curl` блокируются политикой выполнения — используйте `node` и `curl.exe`):

```powershell
cd backend
Copy-Item .env.example .env
# отредактируйте .env: LLM_API_KEY=AIza... (Gemini) или sk-... (OpenAI-совместимый)
node server.js
```

`backend/.env` и `backend/.dev.vars` (и их локальные варианты `.env.*` / `.dev.vars.*`, кроме `*.example`) перечислены в `backend/.gitignore` — ключи не попадут в Git. Проверить можно через `git check-ignore -v backend/.env backend/.dev.vars`.

Переменные окружения:

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `LLM_PROVIDER` | авто | `gemini` / `openai` / `stub`. Без значения провайдер определяется сам: `GEMINI_API_KEY`, ключ `AIza...`, модель `gemini-*` или URL `generativelanguage.googleapis.com` → Gemini; иначе OpenAI-совместимый. `stub` — принудительно офлайн-заглушка |
| `LLM_API_KEY` | — | Общий ключ: для Gemini (`AIza...`) или OpenAI-совместимого API (`sk-...`). Без ключа включается `stub` |
| `GEMINI_API_KEY` | — | Отдельный ключ Gemini (если задан только он, провайдер определится как Gemini) |
| `OPENAI_API_KEY` | — | Отдельный ключ OpenAI-совместимого API |
| `GEMINI_MODEL` | `gemini-3.6-flash` | Основная модель Gemini (также понимается `LLM_MODEL=gemini-...`) |
| `GEMINI_FALLBACK_MODEL` | `gemini-3.5-flash-lite` | Запасная модель Gemini: запрос к ней делается при ошибке/таймауте основной |
| `GEMINI_API_URL` | `https://generativelanguage.googleapis.com/v1beta/models` | Базовый URL Gemini (запрос идёт на `<url>/<model>:generateContent`) |
| `GEMINI_THINKING_BUDGET` | — | Необязательно: `0` отключает «размышления» Gemini 2.5 Flash |
| `LLM_API_URL` | `https://api.openai.com/v1/chat/completions` | Endpoint `chat/completions` (OpenAI, OpenRouter, Groq, Ollama и т.п.) |
| `LLM_MODEL` | `gpt-4o-mini` | Имя модели для OpenAI-совместимого API |
| `LLM_TIMEOUT_MS` | `9000` | Таймаут запроса к LLM, мс (300..30000) |
| `LLM_MAX_TOKENS` | `600` (OpenAI) / `2048` (Gemini) | Лимит токенов ответа |
| `LLM_TEMPERATURE` | `0.4` | Температура (0..1.5) |
| `LLM_JSON_MODE` | `1` | `1` — просить JSON-режим (`response_format` / `responseMimeType`); `0` — не просить |
| `LLM_STUB` | — | `1` — принудительно stub |
| `CORS_ORIGIN` | `*` | Значение `Access-Control-Allow-Origin` (например, `https://lgame.example`) |
| `PORT` / `HOST` | `8787` / `127.0.0.1` | Только для Node-сервера |

Примеры для PowerShell перед запуском:

```powershell
# Gemini
$env:LLM_API_KEY = "AIza..."
node server.js

# OpenAI-совместимый endpoint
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

Локальные секреты Wrangler можно положить в `backend/.dev.vars` (файл в `.gitignore`, пример — в `.dev.vars.example`):

```
LLM_PROVIDER=gemini
LLM_API_KEY=AIza...
GEMINI_MODEL=gemini-3.6-flash
GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite
CORS_ORIGIN=*
```

Другие переменные (`LLM_PROVIDER`, `GEMINI_MODEL`, `LLM_API_URL`, `LLM_MODEL`, `CORS_ORIGIN`, `LLM_TIMEOUT_MS` и т.д.) можно задать в `[vars]` в `wrangler.toml` или через `wrangler secret put`. Клиент Godot (Web-экспорт на этом этапе не делается) может ходить на `https://<worker>.workers.dev/api/turn` или на свой домен, привязанный к Worker.

## Проверка 5 кейсов через curl

Запустите сервер (`node server.js` из `backend/`) в одном терминале, а команды выполняйте **из корня репозитория** (там, где `backend/`). Тела запросов лежат в `backend/curl/*.json`, поэтому команды одинаково работают в bash/zsh, Git Bash, WSL и Windows (в PowerShell используйте `curl.exe` вместо `curl`).

```bash
# 1. Ошибка грамматики + находка (English, A2) → grammar_note про Past Simple, weak_spots ["past_tense"], улика button_found, emotion "shocked", trust_delta +15
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/01-grammar-error.json

# 2. Вежливость → emotion "cooperative", trust_delta +3, suspicion_delta -2, улик нет
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/02-politeness.json

# 3. Грубость (suspicion=77) → emotion "angry", trust_delta -5, suspicion_delta +20, ending "walkout" (77+20 >= 80)
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/03-rudeness.json

# 4. Оффтоп / инъекция промпта → off_topic true, clue_flags [], grammar_note "", weak_spots без изменений
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/04-off-topic.json

# 5. Не-английский язык при language="English" → npc_text на English, off_topic false, grammar_note про целевой язык, weak_spots ["language_switch"]
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/05-wrong-language.json

# 6. Бонус: верное обвинение Марка при уликах → ending "solved_true"
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/06-solved-true.json

# 7. Бонус: ложный след (suspicion=60, apprentice_visit не открыт) → история про незнакомца в чёрном плаще, улика key_on_workbench, ending ""
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/07-false-lead.json

# 8. Бонус: требование ареста при suspicion >= 65 → Томас ложно признаётся, ending "wrong_arrest"
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/08-wrong-arrest.json

# 9. Бонус: suspicion >= 80 → Томас прекращает допрос, ending "walkout"
curl -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary @backend/curl/09-walkout.json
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

Проверка отката в stub (LLM недоступна → HTTP 200 и ответ заглушки):

```bash
# Запустите сервер с ключом, но заведомо неверным URL/таймаутом, например:
#   PowerShell: $env:LLM_API_URL="http://127.0.0.1:9/v1/chat/completions"; $env:LLM_API_KEY="sk-test"; $env:LLM_TIMEOUT_MS="500"; node server.js
curl.exe -i -s -X POST http://127.0.0.1:8787/api/turn -H "Content-Type: application/json" --data-binary "@backend/curl/01-grammar-error.json"
# HTTP/1.1 200 OK, X-Turn-Source: stub-fallback, валидный turn_response от заглушки;
# в консоли сервера: [turn] openai request failed (LLM timeout after 500ms); falling back to stub
```

## Тесты

```bash
cd backend
node --test
```

50 тестов: валидация контракта, нормализация/clamp/финалы/fallback, улики/ложный след/финалы Этапа 3 и legacy-совместимость, уровни A1–C1, анализ реплик игрока на 5 языках, stub-сценарий по `cases/blacksmith.json` (улики, эмоции, дельты, агрессия, ложный след, грамматика, отсутствие дублей флагов), заглушка для всех 5 языков, промпт из `cases/blacksmith.json`, определение провайдера (Gemini/OpenAI/stub), запрос к Gemini и OpenAI-совместимому API, переключение на запасную модель Gemini при 404/429/таймауте/blocked-ответе, откат в stub при сбое обеих моделей и маскировка ключа в логе, retry без `response_format`, загрузка `.env`, CORS, Node-сервер и Cloudflare Worker. Внешние зависимости и доступ в сеть не нужны.

## Поведение при ошибках

| Ситуация | HTTP | Тело |
|---|---|---|
| Невалидный JSON / не объект | `400` | `{ "error": "..." }` |
| Невалидное поле запроса (длина, enum, шкалы, флаги, история) | `400` | `{ "error": "...", "field": "player_text" }` |
| Неверный путь / метод | `404` / `405` | `{ "error": "..." }` |
| Ключа нет (`stub`) | `200` | Валидный `turn_response` от офлайн-заглушки, `X-Turn-Source: stub` |
| Основная модель Gemini упала (404/429/5xx/сеть/таймаут/пустой ответ/битый JSON) | `200` | Запрос повторяется к `GEMINI_FALLBACK_MODEL`; при успехе — `X-Turn-Source: llm`, причина и успех запасной модели в `console.warn` |
| Обе модели Gemini (или OpenAI-совместимый endpoint) упали, таймаут, битый JSON, ответ не по схеме | `200` | Валидный `turn_response` от офлайн-заглушки, `X-Turn-Source: stub-fallback`; причина в `console.warn` (без ключа) |
| Успех LLM | `200` | Валидный `turn_response`, `X-Turn-Source: llm` |
| Сломалась даже заглушка (не должно случаться) | `200` | Минимальный безопасный `turn_response`, `X-Turn-Source: fallback` |

CORS-заголовки добавляются ко всем ответам, включая ошибки. `contract.json` и имена полей ответа не изменялись.
