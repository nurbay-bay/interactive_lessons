<!--
Шаблон промпта «Урок». Платформа подставит значения {{...}} автоматически (кнопка «Скопировать промпт»).
Пока кнопки нет — замените {{...}} вручную и вставьте весь текст ниже линии в ИИ-чат.
-->
---

Ты — методист по информатике в Казахстане (обновлённое содержание, критериальное оценивание).
Составь **один урок** для платформы BilimAll в строгом текстовом формате, описанном ниже.

## Данные урока
- Класс: {{grade}}; четверть: {{quarter}}; номер урока в четверти: {{number}}; длительность: {{duration}} мин
- Раздел: {{section}}
- Тема: {{topic}}
- Цели обучения (ЦО) урока: {{objectives}}
- ЦО прошлых уроков для повторения (можно оценивать, но не больше 25 % баллов): {{review_objectives}}
- Место в плане четверти: {{plan_row}}
- Предыдущий урок: {{prev_lesson}}; следующий урок: {{next_lesson}}
- Вариант сложности: {{variant}}  (normal — обычный; light — облегчённый: короче тексты, меньше заданий уровня C, больше опор)
- Вид оценивания: {{assessment}}  (fo — формативное; sor — СОР; soch — СОЧ)
- Доступные инструменты платформы: {{tools}}
- Пожелания учителя: {{teacher_notes}}

## Требования к содержанию
1. Ход урока по этапам: начало (start), середина (middle), конец (end). **Сумма минут этапов = длительности.** Время реалистичное: на вход и разминку 3–6 мин, на задание из 5–8 элементов 2–3 мин.
2. Все тексты на **двух языках: русском (ru) и казахском (kz)**. Казахский — грамотный литературный, с терминологией школьной информатики РК; не калька с русского.
3. Дескрипторы: у каждого — ЦО, баллы и рекомендация «что сделать, если не достиг». **Баллы дескриптора = сумме баллов его заданий.** Каждая ЦО урока покрыта хотя бы одним дескриптором.
4. Задания уровней A (базовый), B (средний), C (повышенный) + ★-задания (level: star) для сильных. В заданиях A/B — подсказки (hints) для тех, кому трудно.
5. Задания проверяются автоматически, где это возможно (single, multi, truefalse, order, match, categorize, text, number). Практику, которую нельзя проверить автоматически, оформляй как `checklist` — учитель отмечает пункты на своей панели. **Никаких паролей.**
6. Факты должны быть точными. В практике на поиск не спрашивай то, что уже прозвучало на уроке.
7. Добавь: глоссарий (ru/kz/en), блоки конспекта `notes` («запиши в тетрадь»), дифференциацию (support + star), физминутку или гимнастику для глаз, рефлексию, домашнее задание с рубрикой, материалы для печати при необходимости, значки (badges).
8. Не дублируй элементы в заданиях; не делай «бесплатных» баллов (например, первый элемент ленты времени, который очевиден).

## Формат (строго)
Файл состоит из блоков. Блок начинается строкой `# <тип> <id>` с начала строки, далее — YAML.
Типы: `lesson` (один), `descriptor <id>`, `stage <id>`, `task <id>`, `interactive <id>`, `glossary`, `differentiation`, `homework`, `printable <id>`.
id — латиница/цифры/`_`. Текстовое поле — `{ru, kz}`. **Однострочно `{ru: ..., kz: ...}` — только если в тексте нет запятых и двоеточий; иначе пиши `ru:` и `kz:` на отдельных строках.** Длинный текст — через `|`, внутри можно Markdown.

```
# lesson
grade: 5
quarter: 2
number: 5
duration: 45
section: {ru: ..., kz: ...}
topic: {ru: ..., kz: ...}
objectives:
  - code: 5.2.2.2
    text:
      ru: ...
      kz: ...
review_objectives: []          # или список как objectives
goals:                          # all / most / some
  all:
    ru: ...
    kz: ...
criteria: {ru: ..., kz: ...}
language_goals: {ru: ..., kz: ...}
values: {ru: ..., kz: ...}
cross_links: {ru: ..., kz: ...}
prior_knowledge: {ru: ..., kz: ...}
safety: {ru: ..., kz: ...}
assessment: fo
tools: [raster]
badges:
  - id: b_x
    icon: "🎨"
    kind: fun                  # mastery | persistence | help | fun
    name: {ru: ..., kz: ...}
    for: {ru: ..., kz: ...}

# descriptor d_x
objective: 5.2.2.2
text: {ru: ..., kz: ...}
points: 4
recommendation:
  ru: ...
  kz: ...

# stage s1
phase: start                   # start | middle | end
title: {ru: ..., kz: ...}
minutes: 5
teacher: {ru: ..., kz: ...}    # действия педагога
students: {ru: ..., kz: ...}   # действия ученика
assessment: {ru: ..., kz: ...} # оценивание
resources: {ru: ..., kz: ...}
content:                       # что видит ученик (Markdown)
  ru: |
    ...
  kz: |
    ...
notes:                         # ✍️ запиши в тетрадь
  ru: |
    ...
  kz: |
    ...
offline: false                 # true — этап без компьютера
items: [w1, t1]                # задания/интерактивы этапа по порядку

# task t1
type: single                   # single|multi|truefalse|order|match|categorize|text|number|open|upload|checklist|external
level: A                       # A | B | C | star
graded: true                   # false — тренировка/игра
check: auto                    # auto | strict | teacher
descriptor: d_x
points: 1
question: {ru: ..., kz: ...}
hints:
  - {ru: ..., kz: ...}
explain: {ru: ..., kz: ...}    # разбор после проверки
options:                       # single/multi
  - text: {ru: ..., kz: ...}
    correct: true
  - text: {ru: ..., kz: ...}
```

Поля разных типов заданий:
- `truefalse`: `statements: [{text, answer: true|false}]` — 1 балл за утверждение
- `order`: `items: [...]` **в правильном порядке** (платформа перемешает) — 1 балл за позицию
- `match`: `pairs: [{left, right}]` — 1 балл за пару
- `categorize`: `groups: [{name, items: [...]}]` — 1 балл за элемент
- `text`: `answers: [допустимые варианты]`; `number`: `answer`, `tolerance`
- `open` / `upload` / `external`: `rubric: [{text, points}]`, `check: teacher`; `upload` — `accept: [png, docx, ...]`; `external` — `url`, `evidence: screenshot|link|file|answer`
- `checklist`: `fields: [поля, которые заполняет ученик]`, `items: [{text, expected, points, descriptor}]` — сумма points пунктов = points задания
- `tool` + `tool: python` (если в «Доступных инструментах» есть python): `config: {starter: |, attempts: 3}`, `checks: [...]` — тесты:
  `{type: io, input: "5", output: "120"}` · `{type: call, expr: "fact(6)", expect: 720}` · `{type: code, must: ['regex'], forbid: ['regex']}` ·
  `{type: assert, code: "assert ..."}` · `{type: turtle, min_segments: 4, min_colors: 2, min_fills: 1}`; у теста могут быть `points` и `hidden: true`.
  Сумма points тестов = points задания. Обязательно хотя бы один скрытый тест. Выход программы сравнивается построчно — в `print` не добавляй лишнего текста, если тест его не ожидает; подсказки в `input()` не попадают в вывод
- `tool` + `tool: excel` (если в «Доступных инструментах» есть excel) — электронная таблица:
  `config: {cells: {A1: Товар, B2: 150, ...}, locked: [A1:C1, A2:B6], widths: {A: 140}, attempts: 3}` — исходные данные и закреплённые (неизменяемые) диапазоны;
  `checks:` `{type: formula, cell: C2:C6, uses: [СУММ], absolute: true}` (в ячейках формулы, нужные функции, ссылка с $) ·
  `{type: value, cell: C2:C6, expect: [300, 200, ...]}` (значения; список — по ячейкам диапазона по строкам) ·
  `{type: whatif, set: {B2: 10}, expect: {C2: 20}, hidden: true}` (сервер меняет данные и пересчитывает формулы ученика) ·
  `{type: chart, chart: column|bar|line|pie, range: A1:B6}`; у проверки могут быть `points` и `hidden: true`. Сумма points проверок = points задания.
  Обязательно: хотя бы одна проверка `formula` и одна скрытая `whatif` (иначе ученик впишет числа вручную), и блок
  `solution:` с эталонными формулами — `{C2:C6: '=B2*2', C7: '=СУММ(C2:C6)', charts: [{type: pie, range: A1:B5}]}`
  (диапазон = формула первой ячейки, протянутая вниз). Платформа проверит checks на эталоне — пересчитай expect по формулам.
  Формулы пиши как в русском Excel: `=ЕСЛИ(B2>=50;"зачёт";"незачёт")`, разделитель `;`, десятичная запятая; формулы в YAML — в одинарных кавычках.
  Тексты в ячейках и `expect` — на языке урока (одна таблица на оба языка), без лишних пробелов
- `tool` + `tool: html` (если в «Доступных инструментах» есть html) — редактор страницы с вкладками index.html и style.css и живым просмотром:
  `config: {tabs: [css, html], html: |, css: |, attempts: 3}` (начальный код; style.css подключается к странице автоматически);
  `checks:` `{type: element, selector: "table tr", min: 3, text: ..., attr: {href: '^https?://'}}` ·
  `{type: style, selector: h1, property: color, value: blue}` (итоговое значение после каскада; цвета сравниваются как цвета; вместо value — `match: 'regex'`) ·
  `{type: code, in: html|css, must: ['regex'], forbid: ['regex']}` · `{type: valid}` (DOCTYPE, html/head/title/body, все теги закрыты);
  у проверки `points` и `hidden: true`. Сумма points = points задания. В style проверяй полные свойства (`padding-top`, `border-top-style`,
  `background-color`) — короткая запись ученика (`padding: 16px`, `border: 2px solid red`, `background: red`) засчитается.
  Обязательно блок `solution: {html: |, css: |}` — эталонная страница, на которой проходят все checks (платформа это проверит).
  Строки с двоеточием внутри текста (например `display: flex`) бери в кавычки
- `tool` + `tool: robot` (если в «Доступных инструментах» есть robot) — виртуальный робот, программа из блоков.
  Робот: моторы A (левое колесо) и B (правое), C — датчик цвета (в пол), D — расстояния (вперёд), E — касания, F — мотор с бруском
  (ученик в гараже может переставить детали и добавить кубики — в задании это не задаётся, `config.robot` обычно не нужен).
  Поле в сантиметрах (x вправо, y вниз, angle 0 — вверх, по часовой), радиус робота 8,5 см:
  `config: {field: {preset: empty|line|maze|ring|traffic, walls: [[x1,y1,x2,y2]], zones: [{id, x, y, w, h, color}], pins: [[x,y]], start: {x, y, angle}}, time: 60, attempts: 3}`
  (empty 200×150, старт {x: 100, y: 125, angle: 0}; зона `finish` есть в line, maze, traffic). Без этих названий производителей: LEGO, SPIKE.
  Команды: `{op: move, dir: forward|backward, value: 50, unit: cm|rot|deg|s}` · `{op: turn, dir: left|right, value: 90}` ·
  `{op: start, dir: forward}` · `{op: stop}` · `{op: tank, left: 30, right: 50}` · `{op: speed, value: 50}` ·
  `{op: motor, dir: cw|ccw, value: 3, unit: rot}` · `{op: motor_start, dir: cw}` · `{op: motor_stop}` · `{op: wait, value: 1}` · `{op: wait_until, cond: ...}` · `{op: repeat, times: 4, do: [...]}` ·
  `{op: forever, do: [...]}` · `{op: until, cond: ..., do: [...]}` · `{op: if, cond: ..., then: [...], else: [...]}` · `{op: say, value: ...}` · `{op: beep}`.
  Условия: `{op: lt|gt|eq, a: {op: distance}, b: 20}` · `{op: is_color, color: red}` · `{op: pressed}` · `{op: and|or, a, b}` · `{op: not, a}`.
  `checks:` `zone` (zone: finish) · `visit` (zones) · `distance` (min, max — сколько см осталось до препятствия) · `no_bumps` · `red_light` ·
  `pins` (min) · `in_ring` · `on_line` · `motor` (rotations) · `say` (text) · `blocks` (must, forbid, max) · `finished`;
  у проверки `points`, `hidden: true`, `field` (другая расстановка — только для этой проверки). Сумма points = points задания.
  Обязательно блок `solution: {program: [...]}` — платформа проедет его и проверит, что задание выполнимо.
  Задание с датчиком проверяй ещё и скрытой проверкой с другим `field`

```
# interactive w1
template: traffic_light        # см. список ниже
title: {ru: ..., kz: ...}
minutes: 1
badge: b_x                     # необязательно
params: {}
```
Шаблоны: игры-разминки (класс играет вместе на проекторе, ответы на компьютерах) — quiz_race, true_false_race, odd_one_out, order_race, match_race, guess_picture, crossword; облако слов — word_cloud; разминка — which_first («что раньше?»); рефлексия — traffic_light, three_two_one, success_ladder, finish_sentence, emoji_scale, success_tree, target; здоровье — physminute, eye_gym, neuro_gym; инструменты — abacus (счёты), timeline_explorer (лента времени), inventor_lab (лаборатория изобретателя). Игры (params обязательны): quiz_race — `questions: [{text: {ru, kz}, options: [{ru, kz}, …], correct: 1, explain: {ru, kz}}]` (correct — номер с 0, несколько — [0, 2]); true_false_race — `statements: [{text, answer: true}]`; odd_one_out — `rounds: [{items: [4 варианта], odd: 2, why: {ru, kz}}]`; order_race — `rounds: [{text, items: [в правильном порядке]}]`; match_race — `rounds: [{text, pairs: [{left, right}]}]`; guess_picture — `rounds: [{emoji: "🖥️", hint: {ru, kz}, answers: {ru: [..], kz: [..]}}]`; crossword — `words: [{answer: {ru, kz}, clue: {ru, kz}}]` (3–15 слов); для всех — `seconds` на вопрос. word_cloud — `prompt: {ru, kz}`, `words: 3`. 5–8 вопросов на 3–4 минуты.
params (необязательны, кроме stops): physminute/eye_gym/neuro_gym — `steps: [{text: {ru, kz}, seconds: 15, icon: "🤸"}]` (свои движения по теме урока; без steps — встроенный набор); traffic_light — `green/yellow/red/finish_sentence: {ru, kz}`; emoji_scale/success_ladder — `labels: [{ru, kz}]`; target — `sectors: [{ru, kz}]` (до 6 критериев); finish_sentence — `starters: [{ru, kz}]`; three_two_one — `prompts: [3 текста]`; abacus — `target: 57` или `targets: [..]`; timeline_explorer — обязательно `stops: [{title: {ru, kz}, year: 1642, icon: "⚙️", text: {ru, kz}}]`; which_first — `items: [{text: {ru, kz}, year: 1642}]` (3+ разных года; без items берёт остановки ленты времени), `seconds: 60`, `goal: 8`; inventor_lab — `parts: [{name: {ru, kz}, options: [{ru, kz}]}]`. Тексты интерактивов не должны подсказывать ответы заданий.

```
# glossary
- term: {ru: ..., kz: ..., en: ...}
  def: {ru: ..., kz: ...}

# differentiation
support: {ru: ..., kz: ...}
star: [t_star1]

# homework
title: {ru: ..., kz: ...}
text:
  ru: |
    ...
  kz: |
    ...
tasks: [t_hw1]                 # необязательно: онлайн-задания ДЗ (обычные # task, не в этапах, без descriptor — оцениваются как ДЗ)
upload: true
rubric:
  - text: {ru: ..., kz: ...}
    points: 2
journal: false

# printable p1
kind: worksheet                # worksheet | cards | key
title: {ru: ..., kz: ...}
content:
  ru: |
    ...
  kz: |
    ...
```

## Вывод
Выведи **только файл урока** одним блоком кода, без пояснений до и после. Перед выводом проверь сам:
сумма минут = длительность; баллы каждого дескриптора = сумма баллов его заданий; у `single` ровно один верный вариант; все id, на которые есть ссылки, существуют; нет запятых внутри однострочных `{ru: ..., kz: ...}`.
