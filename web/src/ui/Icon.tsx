/* eslint-disable react-refresh/only-export-components */
// Единый набор иконок вместо эмодзи. Ключ — исходный символ: данные (каталог интерактивов,
// значки, настроения) можно хранить как раньше, а рисуются они SVG-иконками одного стиля.
import type { ReactNode } from 'react'
import { Circle, Award, Baby, BarChart3, Battery, BookOpen, Bot, Brain, Calculator, Check, CheckCircle2, CheckSquare, Clock, Cloud, Dices, Download, Eye, FileText, Flag, Flame, FolderOpen, Footprints, Globe, GraduationCap, HandHelping, Hand, Hourglass, Home, Image, Info, Key, Keyboard, Layers, Lightbulb, Link2, ListChecks, Lock, Map, MessageCircle, Monitor, Moon, Paperclip, Pause, Pencil, Play, Plus, Presentation, Printer, Puzzle, RefreshCw, RotateCcw, Save, School, Scissors, Search, Settings, Smartphone, Smile, Frown, Meh, Square, Star, Stethoscope, Sun, SunMoon, Target, Timer, Trash2, Trophy, Upload, Users, WifiOff, Wind, Wrench, X, XCircle, TriangleAlert, Scale, Sprout, Dumbbell, PersonStanding, Leaf, TreePine, Mountain, Apple, Flower2, Ear, Glasses, Watch, Gem, Shirt, Atom, Dna, Mic, Palette, Signal, Hash, ArrowDown, ArrowUp, ChevronLeft, Maximize, Mail, Medal, ThumbsUp, Sparkles, Shield, Terminal } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

const MAP: Record<string, LucideIcon> = {
  '✅': CheckCircle2, '✔': Check, '✔️': Check, '☑': CheckSquare, '☑️': CheckSquare, '☐': Square, '⬜': Square,
  '❌': XCircle, '✖': X, '⛔': XCircle, '⚠️': TriangleAlert, '❓': Info, 'ℹ️': Info,
  '▶': Play, '◀': ChevronLeft, '⏸': Pause, '⏹': Square, '🏁': Flag, '🔁': RefreshCw, '🔄': RefreshCw, '↩': RotateCcw,
  '⭐': Star, '★': Star, '🏆': Trophy, '🏅': Medal, '🥇': Award, '🥈': Award, '🥉': Award, '💪': Dumbbell, '🔥': Flame,
  '🏠': Home, '🏫': School, '🧑': GraduationCap, '👥': Users, '🤝': HandHelping, '🦸': Shield,
  '✋': Hand, '✊': Hand, '👌': ThumbsUp, '⏳': Hourglass, '⌛': Hourglass, '⏱': Timer, '⏰': Clock, '🕐': Clock, '🕰️': Clock, '⌚': Watch,
  '💡': Lightbulb, '👀': Eye, '👁': Eye, '👁️': Eye, '🎲': Dices, '🟡': Circle, '🟢': Circle, '🔴': Circle, '🔘': Circle,
  '🖨️': Printer, '📄': FileText, '📋': ListChecks, '📝': Pencil, '✎': Pencil, '✏️': Pencil, '✍️': Pencil,
  '➕': Plus, '＋': Plus, '📴': WifiOff, '📶': Signal, '📱': Smartphone, '🎒': School, '🛠️': Wrench, '🔧': Wrench, '🤖': Bot,
  '💾': Save, '🔒': Lock, '🔑': Key, '🎯': Target, '💬': MessageCircle, '📨': Mail, '📎': Paperclip, '📖': BookOpen, '📚': BookOpen,
  '⚖️': Scale, '⚙️': Settings, '📥': Download, '⬇': ArrowDown, '⬇️': ArrowDown, '⬆️': ArrowUp, '📤': Upload, '🔍': Search,
  '☀️': Sun, '🌙': Moon, '🌓': SunMoon, '📽️': Presentation, '💻': Monitor, '🖥️': Monitor, '🗺️': Map, '🗑': Trash2,
  '🐍': Terminal, '⛶': Maximize, '📈': BarChart3, '📊': BarChart3, '🧮': Calculator, '🌱': Sprout, '☁️': Cloud, '🧠': Brain,
  '🏃': PersonStanding, '🤸': PersonStanding, '🙆': PersonStanding, '🧘': PersonStanding, '🚶': Footprints, '👣': Footprints, '🧗': Mountain,
  '🔗': Link2, '🔢': Hash, '🌳': TreePine, '🍃': Leaf, '🍎': Apple, '🌸': Flower2, '👓': Glasses, '💍': Gem, '🧢': Shirt,
  '⚛️': Atom, '🧬': Dna, '🗣️': Mic, '🩺': Stethoscope, '🌍': Globe, '🌐': Globe, '🎨': Palette, '🔋': Battery, '💨': Wind,
  '🧩': Puzzle, '🖼️': Image, '😊': Smile, '😄': Smile, '🙂': Smile, '😐': Meh, '🙁': Frown, '😢': Frown, '😣': Frown, '😌': Smile,
  '👂': Ear, '🦵': PersonStanding, '🪟': Layers, '🗂️': FolderOpen, '📂': FolderOpen, '⌨️': Keyboard, '✂️': Scissors, '📷': Image,
  '🦒': Baby, '🔥️': Flame,
}
const FALLBACK = Sparkles

export const EMOJI_RE = /(?:\p{Extended_Pictographic}\uFE0F?|[＋])(?:\u200D\p{Extended_Pictographic}\uFE0F?)*/gu
const CLR: Record<string, string> = { '🟢': 'var(--ok)', '🟡': 'var(--accent)', '🔴': 'var(--danger)' }

export const hasIcon = (e: string) => !!MAP[e] || !!MAP[e.replace(/️/g, "")]

export function Icon({ e, size = '1.05em', className }: { e: string; size?: number | string; className?: string }) {
  const k = e.replace(/\u200D.*$/u, '')
  const key = MAP[e] ? e : MAP[k] ? k : MAP[e.replace(/\uFE0F/g, '')] ? e.replace(/\uFE0F/g, '') : ''
  const C = key ? MAP[key] : FALLBACK
  const filled = key === '🟢' || key === '🟡' || key === '🔴' || key === '⭐' || key === '★'
  return (
    <C
      aria-hidden
      // which sign this is: the browser scenarios tell 🟢 from 🔴 by it
      data-icon={key || undefined}
      className={'ico' + (className ? ' ' + className : '')}
      size={size}
      strokeWidth={2}
      color={CLR[key]}
      fill={filled ? (CLR[key] ?? 'currentColor') : 'none'}
    />
  )
}

/** Строка с эмодзи внутри → текст + иконки. */
export function Rich({ children }: { children: string | null | undefined }): ReactNode {
  const s = children ?? ''
  const out: ReactNode[] = []
  let last = 0
  let i = 0
  for (const m of s.matchAll(EMOJI_RE)) {
    if (m.index! > last) out.push(s.slice(last, m.index))
    out.push(<Icon key={i++} e={m[0]} />)
    last = m.index! + m[0].length
  }
  if (last < s.length) out.push(s.slice(last))
  return <>{out}</>
}

/** Для атрибутов (title, placeholder, alert): убрать эмодзи из строки. */
export function plain(s: string): string {
  return s.replace(EMOJI_RE, '').replace(/\s{2,}/g, ' ').trim()
}
