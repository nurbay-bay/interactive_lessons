// Эталонный урок для HTML/CSS-инструмента (10 кл., 3 четверть, основы CSS).

# lesson
grade: 10
quarter: 3
number: 11
duration: 45
section: {ru: Веб-разработка, kz: Веб-әзірлеу}
topic: {ru: Основы CSS, kz: CSS негіздері}
objectives:
  - code: 10.3.1.4
    text:
      ru: применять CSS-свойства color, background-color, font-size, margin, padding, border для оформления веб-страницы
      kz: web-бетті безендіру үшін CSS қасиеттерін (color, background-color, font-size, margin, padding, border) қолдану
goals:
  all:
    ru: задают цвет текста, цвет фона и размер шрифта с помощью CSS
    kz: CSS көмегімен мәтін түсін, фон түсін және қаріп өлшемін береді
  most:
    ru: оформляют блоки с помощью padding, border и margin
    kz: padding, border және margin көмегімен блоктарды безендіреді
  some:
    ru: применяют стили к классам и располагают меню в строку
    kz: стильдерді кластарға қолданып, мәзірді бір жолға орналастырады
values: {ru: Аккуратность и уважение к читателю сайта., kz: Ұқыптылық және сайт оқырманын құрметтеу.}
cross_links: {ru: Изобразительное искусство — цвет и композиция., kz: Бейнелеу өнері — түс және композиция.}
prior_knowledge:
  ru: Структура HTML-страницы, теги заголовков, абзацев, списков, таблиц.
  kz: HTML-беттің құрылымы, тақырып, абзац, тізім, кесте тегтері.
safety: {ru: Правила работы за компьютером; гимнастика для глаз в середине урока., kz: Компьютермен жұмыс ережелері; сабақ ортасында көзге арналған жаттығу.}
assessment: fo
tools: [html]
badges:
  - id: b_css
    icon: "🎨"
    kind: mastery
    name: {ru: Стилист, kz: Стилист}
    for: {ru: за все задания по CSS без ошибок, kz: CSS бойынша барлық тапсырманы қатесіз орындағаны үшін}

# descriptor d_props
objective: 10.3.1.4
text: {ru: объясняет назначение основных CSS-свойств, kz: негізгі CSS қасиеттерінің қызметін түсіндіреді}
points: 4
recommendation:
  ru: "Повтори таблицу свойств на этапе 1: color — цвет текста, background-color — цвет фона, padding — внутренний отступ, margin — внешний."
  kz: "1-кезеңдегі қасиеттер кестесін қайтала: color — мәтін түсі, background-color — фон түсі, padding — ішкі шегініс, margin — сыртқы шегініс."

# descriptor d_style
objective: 10.3.1.4
text: {ru: оформляет элементы страницы с помощью CSS-правил, kz: CSS ережелерінің көмегімен бет элементтерін безендіреді}
points: 8
recommendation:
  ru: "Проверь запись правила: селектор { свойство: значение; } — после каждого значения ставится точка с запятой."
  kz: "Ереже жазылуын тексер: селектор { қасиет: мән; } — әр мәннен кейін нүктелі үтір қойылады."

# descriptor d_class
objective: 10.3.1.4
text: {ru: применяет стиль к элементам по классу, kz: стильді элементтерге класс бойынша қолданады}
points: 4
recommendation:
  ru: "Класс задаётся в HTML атрибутом class=\"имя\", а в CSS выбирается через точку: .имя { ... }."
  kz: "Класс HTML-де class=\"атау\" атрибутымен беріледі, ал CSS-те нүкте арқылы таңдалады: .атау { ... }."

# stage s1
phase: start
title: {ru: Зачем нужен CSS, kz: CSS не үшін керек}
minutes: 7
teacher:
  ru: Показывает одну и ту же страницу без стилей и со стилями. Объясняет запись CSS-правила и основные свойства.
  kz: Бір бетті стильсіз және стильмен көрсетеді. CSS ережесінің жазылуын және негізгі қасиеттерді түсіндіреді.
students:
  ru: Сопоставляют CSS-свойства и их назначение.
  kz: CSS қасиеттері мен олардың қызметін сәйкестендіреді.
assessment: {ru: Автопроверка задания 1., kz: 1-тапсырманы автотексеру.}
content:
  ru: |
    **CSS** (каскадные таблицы стилей) отвечает за внешний вид страницы, **HTML** — за её содержание.

    ```css
    h1 {
      color: blue;              /* цвет текста */
      background-color: #eeeeee; /* цвет фона */
      font-size: 32px;          /* размер шрифта */
    }
    ```
    `h1` — **селектор** (кого оформляем), `color` — **свойство**, `blue` — **значение**.
  kz: |
    **CSS** (каскадтық стильдер кестесі) беттің сыртқы түріне, **HTML** — оның мазмұнына жауап береді.

    ```css
    h1 {
      color: blue;              /* мәтін түсі */
      background-color: #eeeeee; /* фон түсі */
      font-size: 32px;          /* қаріп өлшемі */
    }
    ```
    `h1` — **селектор** (нені безендіреміз), `color` — **қасиет**, `blue` — **мән**.
notes:
  ru: "✍️ селектор { свойство: значение; } — color, background-color, font-size, margin, padding, border."
  kz: "✍️ селектор { қасиет: мән; } — color, background-color, font-size, margin, padding, border."
items: [t_match]

# stage s2
phase: middle
title: {ru: Цвет и шрифт, kz: Түс және қаріп}
minutes: 12
teacher:
  ru: Объясняет, как подключается файл style.css, и наблюдает за работой. Обращает внимание на точку с запятой.
  kz: style.css файлының қалай қосылатынын түсіндіреді және жұмысты бақылайды. Нүктелі үтірге назар аудартады.
students:
  ru: Пишут CSS-правила для страницы «Мой город» и сразу видят результат.
  kz: «Менің қалам» беті үшін CSS ережелерін жазып, нәтижені бірден көреді.
assessment: {ru: Автопроверка стилей страницы., kz: Бет стильдерін автотексеру.}
content:
  ru: |
    Стили пишутся в отдельном файле **style.css**, который подключается в `<head>`:
    `<link rel="stylesheet" href="style.css">`. Справа сразу видно, как меняется страница.
  kz: |
    Стильдер `<head>` ішінде қосылатын бөлек **style.css** файлына жазылады:
    `<link rel="stylesheet" href="style.css">`. Беттің қалай өзгеретіні оң жақта бірден көрінеді.
items: [t_colors]

# stage s3
phase: middle
title: {ru: Блочная модель, kz: Блоктық модель}
minutes: 12
teacher:
  ru: Рисует на доске блочную модель (содержимое → padding → border → margin). После задания — гимнастика для глаз.
  kz: Тақтада блоктық модельді салады (мазмұн → padding → border → margin). Тапсырмадан кейін — көзге арналған жаттығу.
students:
  ru: Оформляют карточки отступами и рамкой.
  kz: Карточкаларды шегіністермен және жиекпен безендіреді.
assessment: {ru: Автопроверка стилей карточек., kz: Карточка стильдерін автотексеру.}
content:
  ru: |
    Каждый элемент — прямоугольник: **содержимое → padding** (внутренний отступ) **→ border** (рамка) **→ margin** (внешний отступ).

    `border: 2px solid teal;` — толщина, тип линии, цвет. `padding: 16px;` — отступ со всех сторон.
  kz: |
    Әр элемент — тіктөртбұрыш: **мазмұн → padding** (ішкі шегініс) **→ border** (жиек) **→ margin** (сыртқы шегініс).

    `border: 2px solid teal;` — қалыңдығы, сызық түрі, түсі. `padding: 16px;` — барлық жағынан шегініс.
notes:
  ru: "✍️ padding — внутри рамки, margin — снаружи; border: толщина тип цвет."
  kz: "✍️ padding — жиектің ішінде, margin — сыртында; border: қалыңдық түр түс."
items: [t_box, w_eyes]

# stage s4
phase: middle
title: {ru: Классы, kz: Кластар}
minutes: 8
teacher:
  ru: Показывает атрибут class и селектор с точкой. Сильным предлагает задание со звёздочкой (меню в строку).
  kz: class атрибуты мен нүктесі бар селекторды көрсетеді. Күшті оқушыларға жұлдызшалы тапсырманы (бір жолдағы мәзір) ұсынады.
students:
  ru: Добавляют класс абзацам и оформляют его в CSS.
  kz: Абзацтарға класс қосып, оны CSS-те безендіреді.
assessment: {ru: Автопроверка HTML и CSS., kz: HTML және CSS автотексеру.}
content:
  ru: |
    Чтобы оформить **не все** абзацы, а только нужные, им дают **класс**:
    `<p class="important">…</p>`, а в CSS пишут `.important { … }`.
  kz: |
    **Барлық** абзацты емес, тек керектісін безендіру үшін оларға **класс** беріледі:
    `<p class="important">…</p>`, ал CSS-те `.important { … }` деп жазылады.
notes:
  ru: "✍️ class=\"имя\" в HTML → .имя { } в CSS."
  kz: "✍️ HTML-де class=\"атау\" → CSS-те .атау { }."
items: [t_class]

# stage s5
phase: end
title: {ru: Рефлексия, kz: Рефлексия}
minutes: 6
teacher:
  ru: Подводит итоги по дескрипторам, объясняет домашнее задание.
  kz: Дескрипторлар бойынша қорытынды жасайды, үй тапсырмасын түсіндіреді.
students:
  ru: Оценивают своё понимание «светофором».
  kz: Өз түсінігін «бағдаршаммен» бағалайды.
items: [w_ref]

# task t_match
type: match
level: A
descriptor: d_props
points: 4
question: {ru: Сопоставь CSS-свойство и его назначение., kz: CSS қасиетін оның қызметімен сәйкестендір.}
pairs:
  - left: color
    right: {ru: цвет текста, kz: мәтін түсі}
  - left: background-color
    right: {ru: цвет фона, kz: фон түсі}
  - left: padding
    right: {ru: отступ внутри рамки, kz: жиек ішіндегі шегініс}
  - left: margin
    right: {ru: отступ снаружи рамки, kz: жиектен тыс шегініс}

# task t_colors
type: tool
tool: html
level: A
descriptor: d_style
points: 4
question:
  ru: "В файле **style.css** сделай: заголовок **h1** — синим (`blue`), фон страницы (**body**) — светло-серым (`#eeeeee`), все абзацы **p** — шрифтом **18px**."
  kz: "**style.css** файлында: **h1** тақырыбын — көк (`blue`), беттің фонын (**body**) — ашық сұр (`#eeeeee`), барлық **p** абзацтарын **18px** қаріппен жаса."
hints:
  - {ru: "Начни так: h1 { color: blue; }", kz: "Былай баста: h1 { color: blue; }"}
config:
  tabs: [css, html]
  css: |
    /* Напиши стили здесь */
  html: |
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Мой город</title>
      <link rel="stylesheet" href="style.css">
    </head>
    <body>
      <h1>Астана</h1>
      <p>Астана — столица Казахстана с 1997 года.</p>
      <p>Символ города — монумент «Байтерек».</p>
      <footer><p>© 10 класс</p></footer>
    </body>
    </html>
checks:
  - type: style
    selector: h1
    property: color
    value: blue
    points: 1
  - type: style
    selector: body
    property: background-color
    value: '#eeeeee'
    points: 1
  - type: style
    selector: p
    property: font-size
    value: 18px
    hidden: true
    points: 2
solution:
  html: |
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"><title>Мой город</title></head>
    <body><h1>Астана</h1><p>Текст</p><footer><p>© 10 класс</p></footer></body>
    </html>
  css: |
    body { background-color: #eee; }
    h1 { color: #00f; }
    p { font-size: 18px; }

# task t_box
type: tool
tool: html
level: B
descriptor: d_style
points: 4
question:
  ru: |
    Оформи карточки **.card**: внутренний отступ **16px**, сплошная рамка (**solid**) толщиной **2px** любого цвета,
    расстояние между карточками (внешний отступ снизу) — от **10px** до **20px**.
  kz: |
    **.card** карточкаларын безендір: ішкі шегініс **16px**, қалыңдығы **2px** кез келген түсті тұтас жиек (**solid**),
    карточкалар арасындағы қашықтық (төменгі сыртқы шегініс) — **10px**-тен **20px**-ке дейін.
hints:
  - {ru: "border: 2px solid teal; — три значения через пробел.", kz: "border: 2px solid teal; — бос орын арқылы үш мән."}
config:
  tabs: [css, html]
  css: |
    .card {

    }
  html: |
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Языки программирования</title>
      <link rel="stylesheet" href="style.css">
    </head>
    <body>
      <div class="card"><h2>Python</h2><p>Простой и популярный язык.</p></div>
      <div class="card"><h2>JavaScript</h2><p>Язык веб-страниц.</p></div>
      <div class="card"><h2>C++</h2><p>Быстрый язык для игр и систем.</p></div>
    </body>
    </html>
checks:
  - type: style
    selector: .card
    property: padding-top
    value: 16px
    points: 1
  - type: style
    selector: .card
    property: border-top-style
    value: solid
    points: 1
  - type: style
    selector: .card
    property: border-top-width
    value: 2px
    points: 1
  - type: style
    selector: .card
    property: margin-bottom
    match: '^(1[0-9]|20)px$'
    points: 1
solution:
  html: |
    <div class="card"><h2>Python</h2></div><div class="card"><h2>C++</h2></div>
  css: |
    .card { padding: 16px; border: 2px solid #1a9e95; margin: 15px 0; background-color: #f5fffa; }

# task t_class
type: tool
tool: html
level: C
descriptor: d_class
points: 4
question:
  ru: |
    Дай класс **important** двум самым важным правилам (абзацам) и оформи класс в CSS: красный текст (`red`) на жёлтом фоне (`yellow`).
    Атрибут `style` в HTML не используй.
  kz: |
    Ең маңызды екі ережеге (абзацқа) **important** класын бер және оны CSS-те безендір: сары фонда (`yellow`) қызыл мәтін (`red`).
    HTML-де `style` атрибутын қолданба.
config:
  tabs: [html, css]
  html: |
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Правила кабинета</title>
      <link rel="stylesheet" href="style.css">
    </head>
    <body>
      <h1>Правила кабинета информатики</h1>
      <p>Не ешь и не пей за компьютером.</p>
      <p>Не трогай провода и розетки.</p>
      <p>Делай гимнастику для глаз.</p>
      <p>Сохраняй работу в своей папке.</p>
    </body>
    </html>
  css: ""
checks:
  - type: element
    selector: p.important
    min: 2
    points: 1
  - type: style
    selector: p.important
    property: color
    value: red
    points: 1
  - type: style
    selector: p.important
    property: background-color
    value: yellow
    points: 1
  - type: code
    in: html
    forbid: ['\sstyle\s*=']
    name: {ru: Без атрибута style в HTML, kz: HTML-де style атрибутынсыз}
    points: 1
solution:
  html: |
    <p class="important">Не трогай провода.</p><p>Обычный</p><p class="important">Не ешь за компьютером.</p>
  css: |
    .important { color: red; background: yellow; }

# task t_menu
type: tool
tool: html
level: star
points: 2
question:
  ru: "★ Расположи пункты меню **ul.menu** в одну строку (`display: flex`) и убери маркеры списка (`list-style: none`)."
  kz: "★ **ul.menu** мәзір тармақтарын бір жолға орналастыр (`display: flex`) және тізім маркерлерін алып таста (`list-style: none`)."
config:
  attempts: 0
  tabs: [css, html]
  css: ""
  html: |
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"><title>Меню</title><link rel="stylesheet" href="style.css"></head>
    <body>
      <ul class="menu">
        <li>Главная</li>
        <li>Уроки</li>
        <li>Контакты</li>
      </ul>
    </body>
    </html>
checks:
  - type: style
    selector: ul.menu
    property: display
    value: flex
    points: 1
  - type: style
    selector: ul.menu
    property: list-style-type
    value: none
    points: 1
solution:
  html: |
    <ul class="menu"><li>Главная</li><li>Уроки</li></ul>
  css: |
    .menu { display: flex; gap: 20px; list-style: none; }

# interactive w_eyes
template: eye_gym
title: {ru: Гимнастика для глаз, kz: Көзге арналған жаттығу}
minutes: 1

# interactive w_ref
template: traffic_light
title: {ru: Рефлексия, kz: Рефлексия}
minutes: 2

# glossary
- term: {ru: CSS, kz: CSS, en: Cascading Style Sheets}
  def: {ru: язык описания внешнего вида веб-страницы, kz: веб-беттің сыртқы түрін сипаттау тілі}
- term: {ru: Селектор, kz: Селектор, en: Selector}
  def: {ru: часть правила которая указывает какие элементы оформлять, kz: қай элементтерді безендіру керектігін көрсететін ереже бөлігі}
- term: {ru: Внутренний отступ, kz: Ішкі шегініс, en: Padding}
  def: {ru: расстояние от содержимого до рамки, kz: мазмұннан жиекке дейінгі қашықтық}
- term: {ru: Внешний отступ, kz: Сыртқы шегініс, en: Margin}
  def: {ru: расстояние от рамки до соседних элементов, kz: жиектен көрші элементтерге дейінгі қашықтық}
- term: {ru: Класс, kz: Класс, en: Class}
  def: {ru: имя группы элементов для общего стиля, kz: ортақ стильге арналған элементтер тобының атауы}

# differentiation
support:
  ru: Подсказки в заданиях открываются по одной; образец правила на этапе 1; работа в паре.
  kz: Тапсырмалардағы кеңестер бір-бірден ашылады; 1-кезеңдегі ереже үлгісі; жұптасып жұмыс.
star: [t_menu]

# homework
title: {ru: Страница о хобби, kz: Хобби туралы бет}
text:
  ru: |
    Оформи свою страницу о хобби: цвет и размер заголовка, фон страницы, карточка с рамкой и отступами, один класс.
  kz: |
    Хоббиің туралы бетті безендір: тақырыптың түсі мен өлшемі, беттің фоны, жиегі мен шегіністері бар карточка, бір класс.
upload: true
rubric:
  - text: {ru: Использованы не менее пяти разных CSS-свойств, kz: Кемінде бес түрлі CSS қасиеті қолданылған}
    points: 2
journal: false
