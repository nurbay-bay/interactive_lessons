# BilimAll — контекст для Claude

Платформа интерактивных уроков информатики 1–11 кл. (Казахстан, RU+KZ). Учитель не программист: код пишет Claude,
учитель запускает `start.bat` и проверяет. Общение — по-русски.

## Где что
- План и все решения интервью: `docs/plan.md` (этапы M0–M8, отметки «готово»). Отложенное: `docs/backlog.md`.
- Контракт урока с ИИ: `docs/lesson-format.md`, промпты `docs/prompts/`, эталоны `docs/examples/`.
- План четверти: `docs/quarter-plan-format.md`.
- Сервер `server/app/` (FastAPI + SQLModel): `sessions.py` (урок ученика, проверка), `board.py` (панель учителя, отчёт),
  `course.py` + `importers/` (КТП/КТЖ → карта курса, «Отличия от КТП»), `ksp.py` (профили КСП), `tools.py` (проверка Python).
- Сайт `web/src/`: `lesson/` (конвертер, валидатор, оценки, план, промпты), `student/` (плеер), `teacher/`, `ksp/` (экспорт КСП в Word),
  `tools/<инструмент>/` — каждый инструмент изолирован (`tools/python/`: Pyodide в Web Worker, общий `py/harness.py`
  для браузера и серверной проверки через `web/scripts/python-check.mjs`; `tools/excel/`: движок формул `engine.ts` +
  `check.ts` без DOM — сервер запускает их через `node --experimental-strip-types web/scripts/tool-check.mjs`,
  поэтому внутри них импорты с расширением `.ts`; `tools/html/`: `check.ts` на htmlparser2 + css-select + свой каскад CSS,
  тот же путь проверки;
  `tools/robot/`: `sim.ts` — детерминированная физика и интерпретатор (весь заезд считается сразу, экран проигрывает кадры),
  `field.ts` — готовые поля и сборка робота, `program.ts` — дерево команд, `check.ts` + `lesson.ts` — проверки и конвертер (без DOM,
  путь `tool-check.mjs`), `blocks.ts` — блоки RU/KZ и перевод в программу, `BlockEditor.tsx` (Blockly, грузится лениво),
  `Scene.tsx` (three.js), `Garage.tsx`. Без слов LEGO/SPIKE в интерфейсе).
- Офлайн (M4): `server/app/offline.py` (скрытый ключ проверки в `/play`, тот же xorshift в `web/src/lesson/offline.ts`), очередь ответов
  и снимок урока в localStorage, `student/offlineCheck.ts` (проверка тестов и инструментов без сервера), `/api/sessions/{sid}/sync`.
  ZIP/файл/QR: `server/app/packs.py` (сборка `web/dist` + `pack/serve.ps1`, приём `/api/results/import`), `student/PackPages.tsx`,
  `student/ResultsExport.tsx`, `teacher/ResultsReceive.tsx`; подпись HMAC — `lesson/sign.ts` ↔ `offline.py`. Ответы с `uid` применяются один раз.
- Печать / PDF: `web/src/print/` (`model.ts` — бумажный вид заданий и ключ с одинаковым перемешиванием, `PrintView.tsx` — листы A4,
  PDF = «Сохранить как PDF» браузера). QR на этап: `/play/<sid>?stage=N`, вход сохраняет `?next=`.
- Урок под управлением учителя и проектор (M5): `server/app/classroom.py` (`LessonSession.control`: этап, таймер, «Внимание», случайный ученик;
  `/live` опрашивают ученики, `/projector` + `/projector/live` — проектор, без ответов и без имён рядом с результатами),
  `web/src/lesson/control.ts` (таймер по часам сервера, `stageOpen`), `teacher/LessonControl.tsx`, `teacher/Projector.tsx`, `student/ClassControl.tsx`.
  Присутствие — одна строка на ученика и урок (уникальный индекс, `db.unique_presence`).
- Интерактивы: `web/src/interactives/` — `catalog.ts` (шаблоны, готовность, проверка `params` для конвертера), `healthSteps.ts`
  (наборы упражнений, `runAt` — шаг по часам сервера), компоненты `Health`/`Reflections`/`Special`, `InteractiveView` (ученик),
  `ProjectorInteractive` (проектор). Сервер: `control.run` в `classroom.py`, рефлексия — `reflection_of` (сигнал + текст).
  Параметры шаблонов — таблица в `docs/lesson-format.md` §2.5. Тексты интерактивов не должны раскрывать ответы заданий.
- Игры-разминки: `server/app/games.py` (вопросы как псевдо-задания → `grading.task_fraction`, вид без ответов для `student_view`,
  раскладка кроссворда), живая игра — `control.game` + `POST /api/sessions/{sid}/game` в `classroom.py`; сайт — `interactives/GameQuestion`,
  `Games` (в одиночку / оверлей с классом), `ProjectorGame`, `WordCloud`. Имена в рейтинге — только если учитель включил топ-5.
- ДЗ и «Догони урок»: `server/app/homework.py` (`LessonSession.homework` — задано/срок, `HomeworkWork` — файлы, комментарий, критерии,
  оценка; файлы в `uploads/` рядом с базой), `grading.homework_tasks` — задания ДЗ не входят в баллы урока. «Догони урок» —
  `sessions.is_catchup` (урок закрыт и ученик в `absent_ids`): ответы принимаются, «н» остаётся (`mark_present` не снимает её после закрытия).
  Сайт: `student/HomeworkPage.tsx` (`/hw/<sid>`), списки на странице ученика (`/api/students/{id}/todo`), `teacher/HomeworkTab.tsx`.
- Группы и роли (M5): `server/app/groups.py` (`control["groups"]`: состав и круг ротации; ученик в `/live` видит только свою группу), `teacher/Groups.tsx` (панель учителя, проектор `show=groups`, плашка ученика). Общий текст группы: `server/app/collab.py` (WebSocket `/api/sessions/{sid}/collab/{gid}`: сервер только ретранслирует и помнит обновления Yjs, слияние — на экранах; текст сохраняется в `GroupDoc`, ключ — (урок, `groups_epoch`, группа)), `web/src/collab/` (`useGroupDoc.ts` — линия к комнате, `SharedText.tsx`, `SharedCode.tsx` — `PythonTool` с `shared`, `textDiff.ts`); документы группы: `text`, `code`. Vite проксирует `/api` с `ws: true`. Код, таблица и взаимооценка строятся поверх.
- «Просмотр как ученик»: `teacher/LessonPreview.tsx` + `Player` с `preview` → `/api/preview/*` в `sessions.py` (ничего не сохраняется).

## Правила
- Ученик никогда не получает правильных ответов онлайн: `server/app/student_view.py`; проверяет сервер.
- Любое исправление официального КТП — только как «отличие» с причиной, которое учитель может отклонить.
- Все тексты интерфейса в `web/src/i18n.ts` на RU и KZ.
- Новые поля моделей — только со значением по умолчанию (самодельная миграция в `server/app/db.py`).
- `start.bat` — только латиница (cmd ломает UTF-8 в .bat).
- База: `%LOCALAPPDATA%\BilimAll\bilimall.db` (вне OneDrive).
- **Git: после каждого завершённого шага (проверки прошли) — коммит в `main`** с понятным русским сообщением
  (что сделано). Перед коммитом `git status`: не добавлять базу, `.env`, `settings.local.json`, `node_modules`, `web/public/pyodide/`.
  Без `push` (удалённого репозитория нет) и без переписывания истории (`--amend`, `reset --hard`, `rebase`), если учитель не попросит.

## Проверка перед сдачей
- `cd server && set PYTHONPATH=. && .venv\Scripts\python -m pytest -q`
- `cd web && npx vitest run && npm run build && npx eslint src`
- Браузерный сценарий (Python, Excel, просмотр, HTML) в установленном Chrome: поднять API и Vite на тестовых портах с отдельной БД
  (`BILIMALL_DB=...`, `BILIMALL_API=http://127.0.0.1:8010 npx vite --port 5190`), затем `BASE=http://localhost:5190 npm run e2e`.
