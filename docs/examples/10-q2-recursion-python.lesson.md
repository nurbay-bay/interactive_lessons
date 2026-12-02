// Демо-урок для проверки Python-инструмента (10 кл., 2 четверть, рекурсия).

# lesson
grade: 10
quarter: 2
number: 5
duration: 45
section: {ru: Алгоритмизация и программирование (Python), kz: Алгоритмдеу және программалау (Python)}
topic: {ru: Рекурсия на практике, kz: Рекурсия практикада}
objectives:
  - code: 10.2.1.2
    text:
      ru: разрабатывать программы с использованием рекурсии для решения задач
      kz: есептерді шешу үшін рекурсияны қолданып бағдарламалар әзірлеу
goals:
  all: {ru: пишут рекурсивную функцию факториала, kz: факториалдың рекурсивті функциясын жазады}
  most: {ru: находят базовый случай и шаг рекурсии в новой задаче, kz: жаңа есепте базалық жағдай мен рекурсия қадамын табады}
  some: {ru: рисуют рекурсивный узор черепахой, kz: тасбақамен рекурсивті өрнек салады}
safety: {ru: Правила работы за компьютером., kz: Компьютермен жұмыс ережелері.}
assessment: fo
tools: [python]
badges:
  - id: b_rec
    icon: "🌀"
    kind: mastery
    name: {ru: Мастер рекурсии, kz: Рекурсия шебері}

# descriptor d_base
objective: 10.2.1.2
text: {ru: записывает базовый случай и рекурсивный шаг, kz: базалық жағдай мен рекурсивті қадамды жазады}
points: 2
recommendation:
  ru: "Вспомни: функция должна остановиться (базовый случай), иначе будет RecursionError."
  kz: "Есіңе түсір: функция тоқтауы керек (базалық жағдай), әйтпесе RecursionError болады."

# descriptor d_code
objective: 10.2.1.2
text: {ru: пишет рекурсивную функцию для решения задачи, kz: есепті шешу үшін рекурсивті функция жазады}
points: 8
recommendation:
  ru: Разбери пример факториала на этапе 1 и запусти его по шагам с маленьким n.
  kz: 1-кезеңдегі факториал мысалын талдап, кіші n-мен қадамдап іске қос.

# stage s1
phase: start
title: {ru: Как работает рекурсия, kz: Рекурсия қалай жұмыс істейді}
minutes: 8
content:
  ru: |
    **Рекурсия** — функция вызывает саму себя. Нужны два элемента:
    1. **базовый случай** — когда остановиться;
    2. **рекурсивный шаг** — свести задачу к меньшей.
  kz: |
    **Рекурсия** — функция өзін-өзі шақырады. Екі бөлік керек:
    1. **базалық жағдай** — қашан тоқтау;
    2. **рекурсивті қадам** — есепті кішірегіне келтіру.
notes:
  ru: "✍️ fact(n) = 1, если n ≤ 1; иначе n · fact(n − 1)"
  kz: "✍️ fact(n) = 1, егер n ≤ 1; әйтпесе n · fact(n − 1)"
items: [t_base]

# stage s2
phase: middle
title: {ru: Факториал, kz: Факториал}
minutes: 15
items: [t_fact]

# stage s3
phase: middle
title: {ru: Сумма цифр, kz: Цифрлардың қосындысы}
minutes: 15
items: [t_digits]

# stage s4
phase: end
title: {ru: Рефлексия, kz: Рефлексия}
minutes: 7
items: [w_ref]

# task t_base
type: single
level: A
descriptor: d_base
points: 2
question: {ru: Что будет без базового случая?, kz: Базалық жағдай болмаса не болады?}
options:
  - text: {ru: Функция вернёт 0, kz: Функция 0 қайтарады}
  - text: {ru: Бесконечные вызовы и RecursionError, kz: Шексіз шақырулар және RecursionError}
    correct: true
  - text: {ru: Python сам найдёт выход, kz: Python шығуды өзі табады}

# task t_fact
type: tool
tool: python
level: B
descriptor: d_code
points: 4
question:
  ru: Допиши рекурсивную функцию `fact(n)`. Программа читает число и печатает его факториал.
  kz: "`fact(n)` рекурсивті функциясын толықтыр. Бағдарлама санды оқып, оның факториалын шығарады."
hints:
  - {ru: "Базовый случай: if n <= 1: return 1", kz: "Базалық жағдай: if n <= 1: return 1"}
config:
  starter: |
    def fact(n):
        # напиши здесь
        pass

    n = int(input("n = "))
    print(fact(n))
checks:
  - type: io
    input: "5"
    output: "120"
    points: 1
  - type: call
    expr: fact(10)
    expect: 3628800
    hidden: true
    points: 2
  - type: code
    must: ['fact\(\s*n\s*-\s*1\s*\)']
    points: 1

# task t_digits
type: tool
tool: python
level: C
descriptor: d_code
points: 4
question:
  ru: Напиши рекурсивную функцию `digits(n)` — сумму цифр натурального числа (без циклов и строк).
  kz: "`digits(n)` рекурсивті функциясын жаз — натурал санның цифрларының қосындысы (циклсіз және жолсыз)."
config:
  starter: |
    def digits(n):
        pass
checks:
  - type: call
    expr: digits(1234)
    expect: 10
    points: 1
  - type: call
    expr: digits(7)
    expect: 7
    hidden: true
    points: 1
  - type: assert
    code: "assert digits(9999999999) == 90"
    hidden: true
    points: 1
  - type: code
    forbid: ['\bfor\b', '\bwhile\b', 'str\(']
    points: 1

# task t_tree
type: tool
tool: python
level: star
points: 2
question:
  ru: ★ Нарисуй черепахой рекурсивное дерево (ветка делится на две меньшие).
  kz: ★ Тасбақамен рекурсивті ағаш сал (бұтақ екі кішірек бұтаққа бөлінеді).
config:
  attempts: 0
  starter: |
    import turtle
    t = turtle.Turtle()
    t.speed(0)
    t.left(90)

    def tree(size):
        if size < 10:
            return
        t.forward(size)
        t.left(30)
        tree(size * 0.7)
        t.right(60)
        tree(size * 0.7)
        t.left(30)
        t.backward(size)

    t.color("green")
    tree(80)
checks:
  - type: turtle
    min_segments: 30
    hidden: true
    points: 2

# interactive w_ref
template: traffic_light
title: {ru: Рефлексия, kz: Рефлексия}

# glossary
- term: {ru: Рекурсия, kz: Рекурсия, en: Recursion}
  def: {ru: вызов функцией самой себя, kz: функцияның өзін-өзі шақыруы}
- term: {ru: Базовый случай, kz: Базалық жағдай, en: Base case}
  def: {ru: условие остановки рекурсии, kz: рекурсияның тоқтау шарты}

# differentiation
support: {ru: Подсказка в задании 2 и пример на этапе 1., kz: 2-тапсырмадағы кеңес және 1-кезеңдегі мысал.}
star: [t_tree]
