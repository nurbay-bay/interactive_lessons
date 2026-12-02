"""BilimAll turtle: a subset of the standard turtle module that records drawing
commands instead of using tkinter. The browser animates them on a canvas;
the checker inspects them (segments, colours, fills)."""
import math

COMMANDS = []  # dicts: {"op": ...}; read by the host after the program ends
_COLORS = {"black", "red", "green", "blue", "yellow", "orange", "purple", "pink", "brown", "gray", "grey",
           "white", "cyan", "magenta", "gold", "violet", "navy", "lime", "darkgreen", "lightblue", "skyblue"}


def _color(args):
    if len(args) == 1:
        c = args[0]
        if isinstance(c, (tuple, list)):
            r, g, b = c
            if max(r, g, b) <= 1:
                r, g, b = r * 255, g * 255, b * 255
            return "#%02x%02x%02x" % (int(r), int(g), int(b))
        return str(c)
    if len(args) == 3:
        return _color([tuple(args)])
    raise TypeError("color expects a name, (r, g, b) or r, g, b")


class Screen:
    _bg = "white"

    def bgcolor(self, *args):
        Screen._bg = _color(args)
        COMMANDS.append({"op": "bg", "color": Screen._bg})

    def setup(self, *args, **kwargs):
        pass

    def title(self, *args):
        pass

    def tracer(self, *args, **kwargs):
        pass

    def update(self):
        pass

    def exitonclick(self):
        pass

    def mainloop(self):
        pass

    def bye(self):
        pass


class Turtle:
    _count = 0

    def __init__(self, shape="classic", visible=True):
        Turtle._count += 1
        self._id = Turtle._count
        self._x = self._y = 0.0
        self._h = 0.0  # degrees, 0 = east, counter-clockwise
        self._down = True
        self._pen = "black"
        self._fill = "black"
        self._width = 1
        self._filling = False
        self._poly = []
        self._speed = 3
        self._visible = visible
        COMMANDS.append({"op": "new", "id": self._id, "visible": visible})

    # --- movement -----------------------------------------------------------------
    def _move_to(self, x, y):
        if self._down:
            COMMANDS.append({"op": "line", "id": self._id, "x1": self._x, "y1": self._y, "x2": x, "y2": y,
                             "color": self._pen, "width": self._width, "speed": self._speed})
        else:
            COMMANDS.append({"op": "move", "id": self._id, "x": x, "y": y, "speed": self._speed})
        self._x, self._y = x, y
        if self._filling:
            self._poly.append((x, y))

    def forward(self, d):
        r = math.radians(self._h)
        self._move_to(self._x + d * math.cos(r), self._y + d * math.sin(r))

    def backward(self, d):
        self.forward(-d)

    def left(self, a):
        self._h = (self._h + a) % 360
        COMMANDS.append({"op": "turn", "id": self._id, "h": self._h, "speed": self._speed})

    def right(self, a):
        self.left(-a)

    def goto(self, x, y=None):
        if y is None:
            x, y = x
        self._move_to(float(x), float(y))

    def setx(self, x):
        self.goto(x, self._y)

    def sety(self, y):
        self.goto(self._x, y)

    def setheading(self, a):
        self._h = a % 360
        COMMANDS.append({"op": "turn", "id": self._id, "h": self._h, "speed": self._speed})

    def home(self):
        self.goto(0, 0)
        self.setheading(0)

    def circle(self, radius, extent=360, steps=None):
        steps = steps or max(12, int(abs(extent) / 6))
        step_angle = extent / steps
        length = 2 * abs(radius) * math.sin(math.radians(abs(step_angle)) / 2)
        sign = 1 if radius >= 0 else -1
        self.left(sign * step_angle / 2)
        for _ in range(steps):
            self.forward(length)
            self.left(sign * step_angle)
        self.left(-sign * step_angle / 2)

    def dot(self, size=5, *color):
        COMMANDS.append({"op": "dot", "id": self._id, "x": self._x, "y": self._y, "size": size,
                         "color": _color(color) if color else self._pen})

    def write(self, text, move=False, align="left", font=("Arial", 12, "normal")):
        COMMANDS.append({"op": "text", "id": self._id, "x": self._x, "y": self._y, "text": str(text),
                         "color": self._pen, "size": font[1] if len(font) > 1 else 12, "align": align})

    # --- pen ------------------------------------------------------------------------
    def penup(self):
        self._down = False

    def pendown(self):
        self._down = True

    def isdown(self):
        return self._down

    def pensize(self, w=None):
        if w is None:
            return self._width
        self._width = w

    def color(self, *args):
        if len(args) == 2 and not all(isinstance(a, (int, float)) for a in args):
            self._pen, self._fill = _color([args[0]]), _color([args[1]])
        else:
            self._pen = self._fill = _color(args)

    def pencolor(self, *args):
        if not args:
            return self._pen
        self._pen = _color(args)

    def fillcolor(self, *args):
        if not args:
            return self._fill
        self._fill = _color(args)

    def begin_fill(self):
        self._filling = True
        self._poly = [(self._x, self._y)]

    def end_fill(self):
        if self._filling and len(self._poly) > 2:
            COMMANDS.append({"op": "fill", "id": self._id, "points": self._poly, "color": self._fill})
        self._filling = False
        self._poly = []

    def speed(self, s=None):
        if s is None:
            return self._speed
        names = {"fastest": 0, "fast": 10, "normal": 6, "slow": 3, "slowest": 1}
        self._speed = names.get(s, s) if isinstance(s, str) else s

    def hideturtle(self):
        self._visible = False
        COMMANDS.append({"op": "visible", "id": self._id, "visible": False})

    def showturtle(self):
        self._visible = True
        COMMANDS.append({"op": "visible", "id": self._id, "visible": True})

    def shape(self, name=None):
        pass

    def position(self):
        return (round(self._x, 6), round(self._y, 6))

    def xcor(self):
        return self._x

    def ycor(self):
        return self._y

    def heading(self):
        return self._h

    def distance(self, x, y=None):
        if y is None:
            x, y = x
        return math.hypot(x - self._x, y - self._y)

    # aliases from the standard module
    fd, bk, back, lt, rt = forward, backward, backward, left, right
    pu, up, pd, down = penup, penup, pendown, pendown
    width, ht, st = pensize, hideturtle, showturtle
    setpos = setposition = goto
    seth = setheading
    pos = position


Pen = RawTurtle = Turtle
_default = None


def _t():
    global _default
    if _default is None:
        _default = Turtle()
    return _default


def _bind(name):
    def f(*args, **kwargs):
        return getattr(_t(), name)(*args, **kwargs)
    f.__name__ = name
    return f


for _name in ["forward", "fd", "backward", "bk", "back", "left", "lt", "right", "rt", "goto", "setpos", "setposition",
              "setx", "sety", "setheading", "seth", "home", "circle", "dot", "write", "penup", "pu", "up", "pendown",
              "pd", "down", "isdown", "pensize", "width", "color", "pencolor", "fillcolor", "begin_fill", "end_fill",
              "speed", "hideturtle", "ht", "showturtle", "st", "shape", "position", "pos", "xcor", "ycor", "heading",
              "distance"]:
    globals()[_name] = _bind(_name)

_screen = Screen()


def bgcolor(*args):
    _screen.bgcolor(*args)


def done():
    pass


mainloop = exitonclick = done


def reset():
    COMMANDS.clear()
    global _default
    _default = None
    Turtle._count = 0
