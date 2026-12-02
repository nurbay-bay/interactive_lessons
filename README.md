# BilimAll

Платформа интерактивных уроков информатики (1–11 кл., RU/KZ). План: [docs/plan.md](docs/plan.md).

## Запуск
Двойной клик по `start.bat`: откроются сервер (порт 8000) и сайт (http://localhost:5173).
База данных: `%LOCALAPPDATA%\BilimAll\bilimall.db` (вне OneDrive).

Демо-вход: класс 5Б → «Алиева Айгерим», PIN `1234` (у остальных PIN нет).

## Структура
- `server/` — FastAPI + SQLModel (`server/app`), тесты `server/tests`
- `web/` — React + TypeScript + Vite
- `docs/` — план, позже спецификация формата урока и промпты

## Тесты
Браузерный сценарий (учитель → ученик → Python → проверка) в установленном Chrome, при запущенном `start.bat`:
`cd web && npm run e2e`
```
cd server && set PYTHONPATH=. && .venv\Scripts\python -m pytest
cd web && npm run build
```
