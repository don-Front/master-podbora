# План рефакторинга master-podbora

Цель: те же URL, те же JSON-ответы, те же сценарии чата. Меняется только раскладка кода. Один шаг — один логический перенос, после него прогон тестов из шага 0. Поведение не менять в том же шаге, где двигаются файлы.

## Что есть сейчас

Два процесса:

- Django/Daphne — чат, FSM-подсказки, RAG, файлы, заявки. Код: `back/chatbot/`.
- React — виджет и `/admin`. Код: `front/chatbot/src/`. Цена, поиск оборудования, ТКП и 1С идут с фронта на `https://master-turbo-podbor.ru`, мимо Django.
- Данные RAG и каталоги конкурентов: `back/project/` (`config.yaml`, `data/chunks.json`, `data/faiss_index.bin`, `data/competitors/*.yaml`).
- Картинки слайдера: `back/templates/static/`.

Публичный контракт, который нельзя ломать:

- `POST/GET /api/chats/`, `POST /api/chats/<id>/messages/`, `POST /api/hints/`, `GET /health/`.
- Поля ответа сообщения: `bot_response`, `hint_state`, `hint_locked`, карточки (`faq_card`, `competitor_*`, `gas_spu_*`, `order_specs_*`, `rag_sources`) и результаты заявок. Их собирает `MessageViewSet.create` из `MessageFlowContext`.

## Где каша

| Файл | Строк | Что смешано |
| --- | ---: | --- |
| `front/chatbot/src/components/ChatWidget.js` | ~4300 | виджет, FSM, файлы, цена, ТКП/PDF, слайдер, FAQ, тизер |
| `front/chatbot/src/App.css` | ~4500 | стили всех сценариев в одном файле |
| `front/chatbot/src/config.js` | ~560 | несколько способов вычислить URL Django и FastAPI |
| `back/chatbot/api/pdf_order_analysis.py` | ~2100 | OCR, эвристики опросных листов, промпт LLM, кэш |
| `back/chatbot/api/chatbot_core/chatbot.py` | ~1170 | пути к индексу, поиск, детектор, ответ LLM |
| `back/chatbot/api/hints_tree.py` | ~850 | дерево состояний и навигация по нему |
| `back/chatbot/api/services/faq_service.py` | ~780 | данные FAQ и применение к контексту сообщения |
| `back/chatbot/api/gas_spu_wizard.py` | ~740 | сценарий ГРС/СПУ целиком |
| `back/chatbot/api/services/verification_flow.py` | ~710 | поверка и стык с gas wizard |
| `back/chatbot/api/views.py` | ~700 | скачивание файлов, CRUD чатов, оркестрация сообщения, письма |
| `deploy/_main_from_vps.py` | ~4600 | снимок чужого `main.py`, не часть приложения |

Границы слоёв уже начаты и не доведены:

- Роутер есть: `api/services/flow_router.py` → hint / order_specs / start / locked / competitor / faq / RAG.
- Контекст — один мутабельный мешок на ~40 полей: `api/services/message_flow_context.py`. View после `route()` вручную перекладывает поля в HTTP-ответ.
- RAG живёт внутри Django-приложения (`api/chatbot_core/`) и сам ищет `back/project/config.yaml`.
- Доменные модули лежат рядом с `views.py`: `order_specs_*`, `pdf_order_analysis.py`, `submit_*.py`, `email_service.py`, `gas_spu_wizard.py`.
- Два входа в маски конкурентов: `api/competitor_masks/service.py` и `api/services/competitor_mask_service.py`.
- Старый прототип RAG не удалён: `back/project/chat.py`, `back/project/llm_client.py` (дубль `api/chatbot_core/llm_client.py`).
- Старый UI: `back/templates/static/js/app.js`. Боевой UI — React. `public/widget.js` — это загрузчик iframe, его не путать с `ChatWidget.js`.
- Локальный Daphne слушает `:8002`, фронт — `:3001`. Внешние порты `:10111` и `:10112` сняты.
- `src/setupProxy.js` требует `http-proxy-middleware`, в `package.json` зависимости нет.

## Куда прийти

Django-приложение `api` остаётся владельцем моделей, миграций и URL. Бизнес-логика из него уезжает в пакеты рядом, без импорта Django.

```
back/chatbot/
  chatbot/                 settings, asgi, корневые urls
  api/
    models.py
    serializers.py
    urls.py
    http/                  тонкие view: чаты, сообщения, файлы, hints, email
    services/              только application-сервисы, которые знают про Chat/Message
  domain/
    hints/                 дерево и переходы
    order_specs/           правила черновика, текст, разбор файла
    competitors/           маски, парсеры, аналоги, карточки
    faq/
    gas_spu/
    verification/
    submissions/           тела заявок без HTTP Django
  rag/                     бывший chatbot_core: search, detector, llm, sources
  adapters/
    llm.py
    vector_index.py
    ocr.py
    mail.py
    files.py
    podbor_http.py         клиенты к FastAPI/1С, если останутся на бэке
  project/                 как сейчас: config.yaml и data (путь снаружи пакетов)

front/chatbot/src/
  app/                     App.js, routes
  features/
    chat/                  оболочка виджета, лента, ввод, тизер
    hints/
    orderSpecs/
    priceTkp/              цена, комплектующие, PDF ТКП
    equipment/             слайдер и поиск
    competitors/
    faq/
    gasSpu/
    admin/
  shared/
    api/                   api.js + единственный резолвер URL
    ui/
```

Правило импорта:

- `domain` и `rag` не импортируют Django, `rest_framework`, модели.
- `adapters` ходят во внешние системы и файлы.
- `api.http` не содержит сценариев: прочитал запрос, вызвал сервис, отдал сериализатор.
- React-фича не собирает URL и не парсит PDF/base64 чужого сервиса внутри `ChatWidget.js`.

## Шаг 0. Базовая проверка

Зафиксировать, что уже зелёное, до переносов.

Команды из `back/chatbot`:

```
py -3 -m pytest tests/test_medium_normalize.py tests/test_order_specs_intent.py tests/test_price_flow_from_slider.py tests/test_faq_service.py tests/test_faq_api.py tests/test_competitor_mask_rg_t.py tests/test_competitor_mask_others.py tests/test_competitor_mask_new_competitors.py tests/test_competitor_mask_vympel_ktm.py tests/test_competitor_analog_mapper.py tests/test_tech_support_email.py tests/test_message_attachment_upload.py tests/test_product_detector.py -q
```

RAG-тесты (`test_rag_pipeline.py`, `test_rag_multi_product.py`) гонять только на шагах, которые трогают `chatbot_core` / `rag`: им нужны `chunks.json` и `faiss_index.bin`.

После каждого следующего шага — этот набор плюс точечный тест затронутого сценария. JSON `POST /messages/` не менять.

Прогон 2026-12-07, `ORDER_SPECS_SKIP_OCR_WARMUP=1`, 8.2 с:

- 110 passed, 13 subtests passed, 2 failed.
- `tests/test_medium_normalize.py`: `try_normalize_medium_value("пар")` вернул `unknown`, тест ждал `пар`.
- `tests/test_competitor_mask_rg_t.py`: маска `РГ-Т-G400-DN100-PN16-О` ставит `next_state=order_final`, тест ждал `start`.

Это исходные падения, до переносов их не чинить. Раннер: `back/chatbot/pytest.ini` (`DJANGO_SETTINGS_MODULE=chatbot.settings`). Пакеты: `pytest==9.2.0`, `pytest-django==4.14.0`.

## Шаг 1. Один источник портов и прокси

Файлы: `back/chatbot/run_daphne.ps1`, `front/chatbot/package.json`, `front/chatbot/src/setupProxy.js`, `.env.development`.

- Порт Daphne локально `8002`. Внешний контур `:10112` не используется.
- Добавить `http-proxy-middleware@2.0.9` в `devDependencies`. `setupProxy.js` уже рассчитан на API v2 (`createProxyMiddleware({ target, changeOrigin })`).
- Не трогать логику чата.

Сделано: `run_daphne.ps1` слушает `8002`. `http-proxy-middleware@2.0.9` записан в `devDependencies`. Внешние порты `:10111` и `:10112` из запуска, CORS и nginx убраны.

## Шаг 2. Разрезать `views.py` по HTTP-обязанностям

Сейчас в одном файле: отдача `equipment-media`, вложений, FAQ PDF, knowledge-doc; `ChatViewSet`; `MessageViewSet`; `HintsView`; email views.

Вынести в `api/http/` без смены логики:

- `downloads.py` — функции со строки 50 по скачивания.
- `chats.py` — `ChatViewSet`, `generate_chat_title`.
- `messages.py` — `MessageViewSet`.
- `hints.py` — `HintsView`.
- `email_views.py` — `EmailValidationView`, `TestEmailView`.

`api/views.py` на этот шаг только реэкспортит символы, которые импортирует `api/urls.py`. URL не менять.

`Chat.archive_old_chats` / `delete_empty_chats` оставить на модели до шага 7: это уже политика, но перенос вместе с view увеличит diff.

Сделано: обработчики лежат в `api/http/` (`downloads.py`, `chats.py`, `messages.py`, `hints.py`, `email_views.py`). `api/views.py` реэкспортирует их для `urls.py`. URL не менялись.

## Шаг 3. Сервис сообщения вместо тела `create`

`MessageViewSet.create` (~строка 395) делает четыре дела: сохранить сообщение пользователя, собрать `MessageFlowContext`, вызвать `MessageFlowRouter`, сохранить ответ бота и собрать `Response`.

Новый `api/services/message_application.py`:

- `handle_new_message(chat_id, request) -> dict` возвращает уже готовое тело ответа.
- View: валидация входа, вызов сервиса, `Response`.

`MessageFlowContext` и хендлеры в этом шаге не переписывать. Поля ответа скопировать один в один из текущего `create`.

Сделано: `handle_new_message` в `api/services/message_application.py`. `MessageViewSet.create` только вызывает его и возвращает `Response`. JSON тот же.

## Шаг 4. Ответ сценария вместо мешка полей

`MessageFlowContext` одновременно вход, черновик и выход. Из-за этого `create` знает имена всех карточек.

- Ввести `MessageFlowResult` (dataclass только с полями ответа).
- Хендлеры (`hint_flow`, `order_specs_flow`, `start_flow`, `locked_flow`, `price_flow`, `verification_flow`, `faq_service`, `competitor_mask_service`, RAG-ветка роутера) пишут в result, а не в 30 разрозненных атрибутов.
- `flow_router.route` возвращает `MessageFlowResult`.
- `http_request`, `user_message`, файлы остаются во входном объекте. В `domain` их не тащить: хендлеру, которому нужен файл, передавать путь, который application-слой уже сохранил.

Сделано: поля ответа лежат в `MessageFlowResult`. `MessageFlowRouter.route` возвращает его. Запись `ctx.bot_response` попадает в этот объект, вход запроса остаётся на `MessageFlowContext`.

Сигнатуры парсеров конкурентов и формула RAG не менять.

## Шаг 5. Разрезать разбор опросного листа

`pdf_order_analysis.py` оставить фасадом `run_pdf_order_pipeline`, чтобы `order_specs_service.py` не переписывать в том же шаге.

Внутри фасада три модуля:

- `adapters/ocr.py` — EasyOCR, pdf/docx → текст, warmup из `api/apps.py`.
- `domain/order_specs/extract_heuristic.py` — функции `_extract_*` и `_sanitize_*`.
- `domain/order_specs/extract_llm.py` — промпт и разбор JSON модели.

Кэш по sha256 файла остаётся в адаптере. Публичная функция и формат specs прежние. Прогон: `tests/test_order_specs_intent.py` и существующие аудиты опросных листов, если они запускаются локально.

Сделано: OCR в `api/adapters/ocr.py`, эвристики в `api/domain/order_specs/extract_heuristic.py`, промпт и JSON модели в `extract_llm.py`. `pdf_order_analysis.run_pdf_order_pipeline` остался фасадом. `tests/test_order_specs_intent.py`: 35 passed.

## Шаг 6. Вынести RAG из Django-пакета

Перенос `api/chatbot_core/*` → `rag/`:

- `vector_store.py`, `hybrid_search.py`, `embeddings.py`, `reranker.py`, `product_detector.py`, `question_classifier.py`, `query_rewrite.py`, `rag_sources.py`, `rag_messages.py`, `chunk_access.py`.
- `chatbot.py` разделить только по границам, которые уже есть в файле: загрузка конфига/индекса (`rag/bootstrap.py`) и `answer()` (`rag/answer.py`). Алгоритм `answer()` не переписывать.
- `llm_client.py` → `adapters/llm.py`. `rag` получает клиент снаружи, не создаёт путь к YAML сам.
- Путь к `back/project/config.yaml` собирает `api/services/rag_service.py` (он уже это делает) и передаёт в bootstrap.

В `api/chatbot_core/__init__.py` оставить реэкспорт на один шаг, чтобы тесты и `pdf_order_analysis` не обновились все сразу. Следующим коммитом внутри этого же шага обновить импорты тестов и удалить реэкспорт, когда `rg` по `chatbot_core` пуст.

Отдельная проверка внутри шага, без смены порогов: формула score в `VectorStore.search` для `IndexFlatIP`. Если она по-прежнему не переводит inner product в уверенность, исправить только формулу и лог `top_k`, `threshold`, `chunk_types_filter`, первые 3 score. Это единственное изменение поведения, и только если текущая формула не соответствует IP-индексу.

Сделано: пакет `rag/` и `adapters/llm.py`. `api/chatbot_core` удалён, импорты переведены. Эмбеддинги уже с `normalize_embeddings=True`, score остаётся inner product (косинус). В `VectorStore.search` пишется лог `top_k` и первые 3 score. Порог и фильтр типов применяются выше, в `smart_search`, их в поиск индекса не передают. `test_product_detector` и `test_order_specs_intent`: 40 passed.

## Шаг 7. Собрать домен по сценариям

Перенос пакетами, импорты обновить, логику не менять. Порядок такой, потому что нижние не зависят от view:

1. `order_specs_helpers.py`, `order_specs_navigation.py`, `order_specs_text.py` → `domain/order_specs/`. Сервисы `order_specs_service.py` и `order_specs_flow.py` остаются в `api/services`, пока ходят в модель `Chat`. Сделано: модули лежат в `api/domain/order_specs/`. Тесты опросника и цены прошли; старое падение `пар` не трогал.
2. `hints_tree.py`: константа дерева → `domain/hints/tree_data.py`, `get_state` / `get_next_state` / `get_parent_state` → `domain/hints/navigation.py`. Сделано. `api/hints_tree.py` только реэкспортирует их. FAQ, цена и техподдержка: 17 passed.
3. `competitor_masks/` → `domain/competitors/`. `api/services/competitor_mask_service.py` остаётся тонким вызовом `apply_to_context`. Парсеры не сливать в один файл. Сделано: пакет в `api/domain/competitors/`. Пути к YAML подняты на один уровень. Тесты масок: 37 passed; старое падение `РГ-Т` (`next_state=order_final`) не трогал.
4. `gas_spu_wizard.py` → `domain/gas_spu/`. `verification_flow.py` остаётся application-слоем и импортирует домен. Сделано: модуль в `api/domain/gas_spu/gas_spu_wizard.py`. Импорты в `verification_flow` и `hint_flow` обновлены. Логика не менялась.
5. `submit_household_gas.py`, `submit_spu_application.py`, `submit_verification_liquid.py` → `adapters/submissions/` (там `requests` и URL). Чистые сборщики body, если они без сети, оставить в `domain/submissions/`. Сделано: HTTP в `api/adapters/submissions/`. Сборщик тела СПУ в `api/domain/submissions/spu_body.py`. `verification_flow` импортирует адаптеры. POST не вызывался.
6. `email_service.py`, `email_config.py`, `tech_support_email.py` → `adapters/mail/`. Сделано: модули в `api/adapters/mail/`. Тесты техподдержки и цены: 6 passed. SMTP не вызывался.
7. `search_equipment.py` → `domain/equipment/search_params.py` (чистые параметры) или `adapters`, если функция только клеит URL внешнего API. Сейчас это сбор query string — домен. Сделано: модуль в `api/domain/equipment/search_params.py`. HTTP нет. Опросник и цена: 38 passed.

`faq_service.py` не дробить в этом шаге: сначала переехать целиком в `domain/faq/`, HTTP-обвязку оставить в сервисе. Сделано: модуль в `api/domain/faq/faq_service.py`. `api/services/faq_service.py` реэкспортирует его. FAQ-тесты: 23 passed, 102 subtests.

## Шаг 8. Разрезать `ChatWidget.js` по уже существующим функциям

Файл не переписывать. Каждая функция, которая уже объявлена выше `export function ChatWidget`, переезжает в свою фичу. `ChatWidget.js` импортирует их и остаётся владельцем state ленты.

Порядок выноса (снизу вверх, чтобы меньше ловить циклы):

1. `features/chat/greetingTeaser.js` — ключи storage и `read/mark/shouldSchedule*`. Сделано: `src/features/chat/greetingTeaser.js`. В файле остались `clearLegacyGreetingTeaserStorage`, `shouldScheduleGreetingTeaser`, `dismissGreetingTeaser` и текст тизера. Отдельных `read/mark` в `ChatWidget.js` не было.
2. `features/chat/messageKinds.js` — `isTextOnlyBotMessage`, `BOT_WIDGET_MESSAGE_KINDS`, liquid-tz проверки. Сделано: `src/features/chat/messageKinds.js`. Лимиты файлов и `isAllowed*File` оставлены на пункт 3.
3. `features/orderSpecs/files.js` — лимиты и `isAllowed*File`. Сделано: `src/features/orderSpecs/files.js`. `accept` и лимиты байт уехали вместе с проверками файла.
4. `features/orderSpecs/priceBody.js` — `buildEstimatePriceBody`, `resolveOrderSpecsForPrice`, `resolveEquipmentForPrice`. Сделано: `src/features/orderSpecs/priceBody.js`. Вместе уехали их помощники (`numberFromSpecValue`, `jsonNumber`, `equipmentIdFromItem`, `orderSpecsRowsToDraft`), потому что ими пользуется и ТКП, и слайдер.
5. `features/priceTkp/tkpPdf.js` — `pickTkp*`, `buildTkpPdfCard`, `TkpPdfCard`, base64/raw PDF. Сделано: сборка карточки в `src/features/priceTkp/tkpPdf.js`, компонент в `src/features/priceTkp/TkpPdfCard.js`. Проп `pdf` тот же. `buildTkpPdfBody` и комплектующие остались в `ChatWidget.js`.
6. `features/equipment/EquipmentShowcase.js`. Сделано: `src/features/equipment/EquipmentShowcase.js`. Пропсы `items`, `onPick`, `onCurrentItemChange`, `pickDisabled` те же.
7. `features/faq/FaqCard.js`, `features/chat/AttachmentPdfCard.js`, liquid cards. Сделано. Liquid-карточки в `src/features/chat/`. Пропсы те же: `card`, `url`/`filename`/`title`, `templateUrl`, у консультации пропсов нет.
8. Хук `features/chat/useChatWidget.js` — state и обработчики отправки. JSX оболочки остаётся в `ChatWidget.js`. Сделано: `src/features/chat/useChatWidget.js`. JSX остался в `ChatWidget.js`.

Карточки, которые уже в отдельных файлах (`CompetitorMaskCard`, `CompetitorComparisonCard`, `RagSourcesCard`, `GrandGasMetersPriceBlock`, `ServiceCenterPicker`, `orderSpecsConfirmTable`, `gasSpuResultCard`), перенести в папки фич без изменения пропсов. Сделано: CompetitorMaskCard и CompetitorComparisonCard в features/competitors, RagSourcesCard и ServiceCenterPicker и ChatWidgetResize в features/chat, GrandGasMetersPriceBlock в features/priceTkp, OrderSpecsConfirmTable в features/orderSpecs, GasSpuResultCard в features/gasSpu. Пропсы не менялись.

`ChatWidgetResize.js` теперь в `src/features/chat/ChatWidgetResize.js`.

## Шаг 9. Разрезать `App.css`

После шага 8 у каждой фичи есть свои компоненты. CSS переносится классами, которые эти компоненты используют. `App.css` остаётся только для `.App`, `.widget-page`, embed (`widget-embed`).

Не менять значения размеров и цветов. Проверка: виджет, открытый чат, слайдер, карточка ТКП, админка `/admin` на ширине окна и в узком виде.

Сделано: App.css оставлен для .App, .widget-page и widget-embed. Остальные правила разложены по features/* и pages без смены порядка и значений. Подключение: src/cssOrder.js.

## Шаг 10. Один резолвер URL

`config.js` свести к двум функциям:

- `djangoApiBase()` — proxy `/api` в dev, иначе `REACT_APP_API_URL` или `http://127.0.0.1:8002/api`.
- `podborApi(path)` — origin `https://master-turbo-podbor.ru`.

Удалить параллельные ветки `sameOriginApiUrl`, `apiUrlPointsToCraDevServer`, `resolveStaticDevServerDjangoApi`, если их результаты покрываются этими двумя. `api.js` — единственное место `axios`. Компоненты фич получают готовые функции (`createMessage`, `estimatePrice`), не строки URL.

`public/widget.js` не трогать: это встраивание iframe на чужой сайт, не API-клиент.

Сделано: `djangoApiBase()` и `podborApi(path)` в `src/config.js`. Отдельные `sameOriginApiUrl`, `apiUrlPointsToCraDevServer`, `resolveStaticDevServerDjangoApi` убраны. Прод без `REACT_APP_API_URL` по-прежнему ходит на тот же origin `/api`, а `:3000`/`:3001` не вызывают сами себя. `axios` остаётся в `api.js`. `public/widget.js` не менялся.

## Шаг 11. Убрать вторые копии

Только после того, как `rg` подтвердит отсутствие импортов:

- `back/project/chat.py` и `back/project/llm_client.py` — старый прототип. Удалить, данные в `back/project/data/` и `config.yaml` оставить.
- `back/templates/static/js/app.js` и парный `style.css` — старый UI. Удалить, если слайдер читает только картинки из `equipment/`.
- `deploy/_main_from_vps.py`, `deploy/*_from_vps.py`, `deploy/_*.txt` — снимки и диагностика VPS. Перенести в `deploy/archive/` и не импортировать из приложения.
- `back/UML/**` — экспорт редактора диаграмм, не исходник. Убрать из дерева кода.

`deploy_backend.py`, nginx-конфиги и `docker-compose.yml` остаются рабочими скриптами деплоя.

Сделано: удалены `back/project/chat.py`, `back/project/llm_client.py`, `back/templates/static/js/app.js`, `back/templates/static/css/style.css`. Картинки `templates/static/equipment` на месте. Снимки `*_from_vps.py` и `deploy/_*.txt` лежат в `deploy/archive/`. `patch_vps_verification.py` читает архивный `_main_from_vps.py`. `back/UML` удалён.

## Шаг 12. Дожать типы и логи только в перенесённых модулях

На публичных функциях новых пакетов: аннотации Python 3.10+, docstring на application-сервисах, `logging.getLogger(__name__)`. Голый `except` не переносить. В `rag` на каждый поиск логировать `top_k`, `threshold`, фильтр типов чанков и три первых score.

Новые тесты писать на чистые функции, которые и так без Django: навигация hints, сбор `MessageFlowResult` для одного хендлера, эвристика specs, резолвер URL. Существующие тесты не переписывать ради стиля.

Сделано: лог поиска в `rag/answer.py` пишет `top_k`, `threshold`, `chunk_types_filter` и 3 первых score. Голый `except` в письме заменён на `ValueError, TypeError`. `handle_new_message` логирует `chat_id`. Тесты: `tests/test_moved_pure.py`, `front/chatbot/src/config.test.js`.

## Что не делать

- Не переписывать сценарии и тексты подсказок.
- Не сливать FastAPI подбора внутрь Django в этих шагах. Фронт продолжает ходить туда сам, но через `shared/api`.
- Не переименовывать Django app `api` и не трогать миграции.
- Не начинать шаг 8, пока не зелёный шаг 3: иначе ломается и сервер, и виджет в одном diff.
- Не чистить `deploy/` раньше шага 11.

## Порядок работы

Шаги 1 → 2 → 3 обязательны первыми. Шаги 5, 6 и 8 можно вести параллельно только после шага 3: они не делят одни и те же файлы. Шаг 4 делать сразу после 3, до массовых переносов домена, иначе каждый перенос тащит мешок полей.

Следующий исполняемый шаг — шаг 0, затем шаг 1.
