import type { Lang } from '../../lesson/types'
import type { PyError } from './runner'

/** Child-friendly explanation of common Python errors (RU/KZ) + the original message. */
export function explainError(e: PyError, lang: Lang): string {
  const ru: Record<string, string> = {
    SyntaxError: 'Синтаксическая ошибка: проверь двоеточия, скобки и кавычки',
    IndentationError: 'Ошибка отступа: строки внутри if/for/def сдвигаются на 4 пробела',
    NameError: 'Имя не найдено: переменная или функция не создана или написана с опечаткой',
    TypeError: 'Неверный тип данных: например, число складывают со строкой (используй int() или str())',
    ValueError: 'Неверное значение: например, int("abc") — в строке не число',
    ZeroDivisionError: 'Деление на ноль',
    IndexError: 'Индекс за пределами списка',
    KeyError: 'Такого ключа нет в словаре',
    RecursionError: 'Слишком глубокая рекурсия: проверь условие выхода',
    AttributeError: 'У объекта нет такого метода или свойства',
  }
  const kz: Record<string, string> = {
    SyntaxError: 'Синтаксистік қате: қос нүкте, жақша және тырнақшаларды тексер',
    IndentationError: 'Шегініс қатесі: if/for/def ішіндегі жолдар 4 бос орынға жылжиды',
    NameError: 'Атау табылмады: айнымалы не функция құрылмаған немесе қате жазылған',
    TypeError: 'Деректер түрі қате: мысалы, санды жолмен қосу (int() не str() қолдан)',
    ValueError: 'Мән қате: мысалы, int("abc") — жолда сан жоқ',
    ZeroDivisionError: 'Нөлге бөлу',
    IndexError: 'Индекс тізімнен тыс',
    KeyError: 'Сөздікте мұндай кілт жоқ',
    RecursionError: 'Рекурсия тым терең: шығу шартын тексер',
    AttributeError: 'Объектіде мұндай әдіс немесе қасиет жоқ',
  }
  const human = (lang === 'kz' ? kz : ru)[e.type]
  const where = e.line ? (lang === 'kz' ? `${e.line}-жол: ` : `Строка ${e.line}: `) : ''
  return `${where}${human ?? e.type}\n${e.type}: ${e.message}`
}
