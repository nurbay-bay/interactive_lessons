"""Demo data so the site is usable right after the first start."""
from sqlmodel import Session, select

from .db import engine
from .models import School, SchoolClass, Student, Teacher

DEMO_CLASSES = {
    (2, "А"): ["Ахметов Асан", "Бекова Дана", "Иванов Илья"],
    (5, "Б"): ["Алиева Айгерим", "Жумабеков Ерлан", "Смирнова Анна"],
    (8, "А"): ["Ким Арман", "Нурланова Дана", "Петров Максим"],
    (10, "А"): ["Касымов Нурлан", "Ли Виктория", "Омарова Жания"],
}


def seed_demo() -> None:
    with Session(engine) as session:
        if session.exec(select(School)).first():
            return
        school = School(name="Демо-школа")
        session.add(school)
        session.commit()
        teacher = Teacher(school_id=school.id, full_name="Учитель информатики")
        session.add(teacher)
        session.commit()
        for (grade, letter), names in DEMO_CLASSES.items():
            cls = SchoolClass(teacher_id=teacher.id, grade=grade, letter=letter)
            session.add(cls)
            session.commit()
            for i, name in enumerate(names):
                # first student of each class gets a PIN to demo the PIN flow
                session.add(Student(class_id=cls.id, full_name=name, pin="1234" if i == 0 else None))
        session.commit()
