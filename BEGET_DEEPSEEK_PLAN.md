# Деплой чатбота на Beget и замена LM Studio на DeepSeek

Сайт мастера подбора уже на Beget. Чатбот туда ещё не выкладывался. Генерация текста сейчас идёт в LM Studio (`back/project/config.yaml`: `http://192.168.5.53:1234/v1/`, модель `yandexgpt-5-lite-8b-instruct`).

Порядок работ, без перескока:

1. Структура проекта — `REFACTOR_PLAN.md`, с шага 1. Пока этот план не пройден, DeepSeek и Beget не трогать.
2. Замена LM Studio на DeepSeek — шаги 3–4 этого файла.
3. Деплой на Beget — шаги 0–2 и 5–7 этого файла. Шаг 0 (тариф и адреса) нужен непосредственно перед выкладкой, не вместо уборки.

## Что куда едет

| Часть | Сейчас | К деплою |
| --- | --- | --- |
| Статический сайт / виджет | Уже на Beget | Остаётся. Меняется только адрес API чата |
| Django-чатбот (диалоги, подсказки, RAG, разбор опросника, заявки) | Локально, Daphne | Процесс на Beget |
| Ответы и извлечение JSON | LM Studio в локальной сети | `https://api.deepseek.com`, модель `deepseek-chat` |
| Поиск приборов, цена, ТКП, 1С, прайс Гранд, заявки СПУ | FastAPI `master-turbo-podbor.ru` | Не переносить в этом плане. Фронт продолжает ходить туда |
| Эмбеддинги, FAISS, реранкер, EasyOCR | Локальные модели, не LM Studio | Остаются на той же машине, что и Django. DeepSeek их не заменяет |

Три места, где код реально вызывает чат-модель:

1. `api/chatbot_core/llm_client.py` — `LLMClient.generate`. Ответ RAG в `chatbot.py`.
2. `api/pdf_order_analysis.py` — `analyze_specs_with_llm`. JSON по тексту опросного листа. Вызов идёт в `llm.client.chat.completions` напрямую, не через `generate`.
3. `api/order_specs_text.py` — `_llm_extract_text_specs`. JSON из сообщения пользователя. Тоже прямой `chat.completions`.

Оба прямых вызова берут `base_url`, ключ и имя модели из того же `LLMClient`, который собирается в `order_specs_service.py` и при старте RAG. Отдельного клиента заводить не нужно.

`back/project/llm_client.py` и `back/project/chat.py` — старый прототип. В рантайм Django не входят. На Beget их не класть.

## Шаг 0. Тип хостинга Beget

Обычный виртуальный хостинг Beget (PHP, статика) этот чатбот не потянет. Нужен VPS или облачный сервер Beget, где можно держать процесс.

Минимум на машине чатбота:

- исходящий HTTPS на `api.deepseek.com`;
- Python 3.12, долгоживущий процесс (Daphne или gunicorn+uvicorn);
- место под `faiss_index.bin`, `chunks.json` и кэш Hugging Face (эмбеддинги и реранкер качаются при первом старте);
- RAM с запасом: в процессе живут sentence-transformers, FAISS и по желанию EasyOCR. EasyOCR на старте можно не греть: `ORDER_SPECS_SKIP_OCR_WARMUP=1`.

Если сайт лежит на shared-хостинге, чатбот ставится отдельным VPS. Сайт только проксирует или знает URL API. Пока тип сервера не записан (тариф, RAM, есть ли Docker, домен чата), шаги выкладки не начинать.

Зафиксировать три адреса:

- домен сайта, который уже открывается;
- будущий публичный URL Django (`https://<домен>/api/` или отдельный поддомен);
- FastAPI остаётся `https://master-turbo-podbor.ru`.

## Шаг 1. Секреты убрать из дерева

Сейчас ключ LM Studio не закоммичен, но в репозитории есть внутренние адреса и пароль по умолчанию.

- `llm.api_key` не писать в `config.yaml`. Только переменная окружения `DEEPSEEK_API_KEY`.
- Скрипт проброса на внешние порты `deploy/deploy_gateway_nginx.py` удалён вместе с этим контуром. Новые пароли в репозиторий не класть.
- `back/project/config.yaml` после смены провайдера не должен содержать `192.168.5.53` и имя локальной модели. В репозитории оставить пример без ключа: `config.yaml.example`.
- На сервере Beget свой файл окружения, не копия локального `.env.development`.

## Шаг 2. Что входит в поставку

На сервер чатбота копируется только то, без чего процесс не стартует.

Берётся:

- `back/chatbot/` (Django, Daphne);
- `back/project/config.yaml` (уже с DeepSeek, без ключа — ключ в env);
- `back/project/data/`: `chunks.json`, `faiss_index.bin`, `competitors/*.yaml`;
- картинки слайдера `back/templates/static/`;
- собранный фронт, если виджет на Beget обслуживает тот же nginx. Исходники `node_modules` на сервер не класть.

Не берётся:

- `deploy/_*.py`, `deploy/_*.txt`, `deploy/_*.json`, `deploy/*_from_vps.py`, `deploy/_main_from_vps.py` — снимки и разовые проверки VPS;
- `back/project/chat.py`, `back/project/llm_client.py`;
- `back/UML/`;
- локальные базы `db.sqlite3` с машины разработчика. На Beget своя пустая база после `migrate`, либо осознанный перенос боевых чатов.

Полные папки `domain/` и `rag/` до деплоя не создавать. Достаточно, чтобы секрет, адрес модели и мусор поставки были в одном месте.

## Шаг 3. Один клиент DeepSeek

Провайдер меняется в `LLMClient` и в конфиге. Сигнатуры `generate`, `analyze_specs_with_llm` и `_llm_extract_text_specs` не менять, чтобы роутер сообщений и JSON ответа API остались теми же.

Конфиг:

```yaml
llm:
  base_url: https://api.deepseek.com
  model: deepseek-chat
  temperature: 0.2
  max_tokens: 1024
  timeout: 90
```

Ключ читает код: `DEEPSEEK_API_KEY`, если в yaml ключа нет. Запасной ключ `"lm-studio"` убрать: с ним DeepSeek ответит 401, и ошибка будет похожа на «нет модели».

`_normalize_lm_base_url` уже дописывает `/v1`. Для `https://api.deepseek.com` этого хватает. Отдельный SDK не подключать: пакет `openai` уже говорит с совместимым API.

Модель `deepseek-chat`, не `deepseek-reasoner`. Reasoner кладёт рассуждение в `reasoning_content`, а текущий разбор ответа читает `content` и ждёт один JSON. Для RAG и опросников нужна обычная чат-модель.

`max_tokens: 512` у локальной модели режет длинный ответ и обрывает JSON. Для DeepSeek в конфиге 1024. Промпты в `pdf_order_analysis.py` и `order_specs_text.py` не переписывать: они уже требуют один JSON без markdown.

Тексты ошибок в `pdf_order_analysis.py` и комментарии в `llm_client.py`, которые говорят «откройте LM Studio / Local Server», заменить на «проверьте DEEPSEEK_API_KEY, base_url и model». Иначе пользователь на сайте увидит инструкцию про программу, которой на Beget нет.

`get_chatbot()` кэширует клиент. После смены ключа или модели процесс перезапускать.

Аудиты `tests/run_passport_rag_audit.py` и `tests/run_doklad_ol_audit.py` ходят в тот же `LLMClient`. Они подхватят DeepSeek сами. В деплой их не включать.

## Шаг 4. Проверка трёх сценариев до выкладки

Локально, с ключом в окружении и без запущенного LM Studio:

1. Вопрос по паспорту, на который RAG находит чанки. В ответе нет слов chunk, нет обрыва на полуслове, источники по-прежнему карточки, не текст модели.
2. Короткий текст параметров расходомера в сценарии подбора. JSON полей собирается, недостающее по-прежнему спрашивается у пользователя.
3. Один PDF или DOCX опросного листа. OCR остаётся локальным, в DeepSeek уходит уже текст. Спецификация заполняется, при обрыве JSON пользователь видит ошибку про API, не про LM Studio.

Сравнить с текущим поведением: те же ключи specs, тот же `POST /api/chats/<id>/messages/`. Пороги FAISS и формулу score в этом шаге не менять.

Автотесты из шага 0 `REFACTOR_PLAN.md` прогнать ещё раз. Два уже красных теста (`пар` и `next_state` маски РГ-Т) этим переключением не чинить.

Один запрос к DeepSeek в тесте не обязателен в CI: ключ не должен попадать в прогон без env. Достаточно мока `chat.completions` на разбор JSON и один ручной smoke с ключом.

## Шаг 5. Фронт смотрит на чатбот Beget

Сборка виджета сейчас в `.env.production` ходит на `http://192.168.2.225:8002`. В `docker-compose.yml` аргумент сборки — `http://master-turbo-podbor.ru/podbor-api/api`. Для Beget зафиксировать один `REACT_APP_API_URL` на публичный Django.

Не менять в этой сборке:

- `REACT_APP_SEARCH_EQUIPMENT_URL`, цену, ТКП, 1С, Гранд, заявки СПУ и бытового газа — они остаются на `master-turbo-podbor.ru`.

В Django на Beget:

- `DJANGO_ALLOWED_HOSTS` — домен сайта и домен API;
- `DJANGO_CORS_ALLOWED_ORIGINS` и `CSRF_TRUSTED_ORIGINS` — `https://` домена, с которого открывается виджет;
- `DEBUG=0`;
- свой `SECRET_KEY` из env, не дефолт репозитория.

`http-proxy-middleware` в `package.json` нужен только локальному `npm start`. На прод-сборку Beget он не влияет.

## Шаг 6. Процесс и данные на VPS

Порядок на пустой машине:

1. Каталог приложения из шага 2, venv, `pip install -r back/chatbot/requirements.txt`.
2. Env: `DEEPSEEK_API_KEY`, `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=0`, хосты, CORS, `ORDER_SPECS_SKIP_OCR_WARMUP=1`.
3. `manage.py migrate`. Медиа загрузок — отдельный каталог, не внутри гита.
4. Первый старт скачает веса эмбеддингов и реранкера. Проверить, что процесс после этого отвечает на `GET /health/`.
5. Nginx на Beget: сайт отдаёт статику, `/api/` проксируется на Daphne. HTTPS сертификатом Beget или certbot. Снаружи порт приложения не публиковать.
6. systemd или Docker с `restart=always`. Образ из `docker/Dockerfile.backend` можно взять за основу, но `DJANGO_ALLOWED_HOSTS` в `docker-compose.yml` сейчас про LAN и `master-turbo-podbor.ru` — для Beget список заменить, не дополнять десятками внутренних IP.

Картинки приборов виджет берёт с Django (`equipment-media`). Каталог `back/templates/static` должен лежать рядом с приложением, иначе слайдер будет без фото.

## Шаг 7. Приёмка перед переключением сайта

- `GET /health/` с сервера и снаружи через nginx.
- С сайта Beget: открытие виджета, стартовые кнопки, один RAG-ответ, один подбор по тексту. В сети браузера чат идёт на новый API, цена и поиск — по-прежнему на `master-turbo-podbor.ru`.
- В логах Django нет `192.168.5.53` и нет `lm-studio`.
- Ключ DeepSeek не виден в ответе API и не попал во фронтовую сборку (`REACT_APP_` его не содержит).

После этого сайт можно переключить на новый `REACT_APP_API_URL` и задеплоить чатбот. LM Studio на `192.168.5.53` для этого контура больше не нужен.

## Что не делать до этой выкладки

- Не переносить FastAPI подбора и ТКП на Beget.
- Не заменять эмбеддинги и OCR вызовами DeepSeek.
- Не дробить `ChatWidget.js` и `pdf_order_analysis.py` в том же изменении, что и смена провайдера.
- Не коммитить боевой ключ и дамп базы.

Следующий исполняемый шаг — `REFACTOR_PLAN.md`, шаг 2: разрезать `views.py`. DeepSeek и Beget после структуры.
