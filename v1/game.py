"""Authoritative game state. Cells use row-major indices 0..99."""
from secrets import choice, randbelow

SIZES = (4, 3, 3, 2, 2, 2, 1, 1, 1, 1)


def require(ok):
    if not ok:
        raise ValueError("Недопустимое действие")


def cell(n):
    return type(n) is int and 0 <= n < 100


def around(n, diagonal=True):
    for i in range(max(0, n // 10 - 1), min(10, n // 10 + 2)):
        for j in range(max(0, n % 10 - 1), min(10, n % 10 + 2)):
            if diagonal or i == n // 10 or j == n % 10:
                yield i * 10 + j


def validate(fleet):
    require(type(fleet) is list and len(fleet) == len(SIZES))
    blocked = set()
    for ship, size in zip(fleet, SIZES):
        require(type(ship) is list and len(ship) == size and all(map(cell, ship)))
        step = 10 if size > 1 and ship[1] - ship[0] == 10 else 1
        require(ship == [ship[0] + step * i for i in range(size)])
        require(step == 10 or ship[0] // 10 == ship[-1] // 10)
        require(blocked.isdisjoint(ship))
        for n in ship:
            blocked.update(around(n))
    return fleet


def random_fleet():
    while True:
        fleet, blocked = [], set()
        for size in SIZES:
            for _ in range(200):
                n, step = randbelow(100), choice((1, 10))
                ship = [n + step * i for i in range(size)]
                if ship[-1] >= 100 or (step == 1 and n % 10 + size > 10):
                    continue
                if blocked.isdisjoint(ship):
                    fleet.append(ship)
                    for k in ship:
                        blocked.update(around(k))
                    break
            else:
                break
        else:
            return fleet


class Game:
    def __init__(self, solo=False, round_no=1):
        self.solo = solo
        self.round = round_no
        self.fleets = [None, random_fleet() if solo else None]
        self.marks = [[""] * 100 for _ in range(2)]
        self.sunk = [[], []]
        self.turn = (round_no - 1) % 2
        self.move = 0
        self.last = self.winner = None
        self.votes = [False, solo]

    @property
    def phase(self):
        if self.winner is not None:
            return "end"
        return "battle" if all(self.fleets) else "setup"

    def ready(self, p, fleet):
        require(self.fleets[p] is None)
        self.fleets[p] = validate(fleet)

    def shoot(self, p, n):
        q = 1 - p
        marks = self.marks[q]
        require(self.phase == "battle" and self.turn == p and cell(n) and not marks[n])
        self.move += 1
        marks[n] = "miss"
        for ship in self.fleets[q]:
            if n not in ship:
                continue
            marks[n] = "hit"
            if all(marks[k] == "hit" for k in ship):
                self.sunk[q].append(ship)
                for k in ship:
                    marks[k] = "sunk"
                    for j in around(k):
                        if not marks[j]:
                            marks[j] = "water"
                if len(self.sunk[q]) == len(SIZES):
                    self.winner = p
            break
        else:
            self.turn = q
        self.last = [p, n]

    def bot_target(self):
        marks = self.marks[0]
        adjacent = [j for n, mark in enumerate(marks) if mark == "hit"
                    for j in around(n, False) if not marks[j]]
        return choice(adjacent or [n for n in range(100) if not marks[n]])

    def view(self, p):
        q = 1 - p
        return dict(phase=self.phase, round=self.round, move=self.move,
                    fleet=self.fleets[p], ready=bool(self.fleets[q]),
                    own=self.marks[p], enemy=self.marks[q], sunk=self.sunk[q],
                    turn=self.turn == p, last=self.last,
                    won=self.winner == p, voted=self.votes[p], asked=self.votes[q])
