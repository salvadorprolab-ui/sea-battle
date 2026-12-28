export const sizes = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];
export const x = (n) => n % 10,
  y = (n) => Math.floor(n / 10);
export const valid = (n) => Number.isInteger(n) && n >= 0 && n < 100;
export const line = (n, size, step) =>
  Array.from({ length: size }, (_, i) => n + i * step);

export function fits(fleet, idx, ship) {
  if (
    !ship.every(valid) ||
    !(
      ship.every((n) => x(n) === x(ship[0])) ||
      ship.every((n) => y(n) === y(ship[0]))
    )
  )
    return false;
  return fleet.every(
    (other, i) =>
      i === idx ||
      other.every((a) =>
        ship.every(
          (b) => Math.abs(x(a) - x(b)) > 1 || Math.abs(y(a) - y(b)) > 1,
        ),
      ),
  );
}
export function validShip(s) {
  return (
    Array.isArray(s) &&
    s.length > 0 &&
    s.length <= 4 &&
    fits([], 0, s) &&
    [1, 10].some((d) => s.every((n, i) => n === s[0] + i * d))
  );
}
export function validFleet(f) {
  return (
    f === null ||
    (Array.isArray(f) &&
      f.length === 10 &&
      f.every((s, i) => validShip(s) && s.length === sizes[i]) &&
      f.every((s, i) => fits(f, i, s)))
  );
}
export function shuffle() {
  for (;;) {
    const fleet = [];
    for (const size of sizes) {
      let placed = false;
      for (let k = 0; k < 200; k++) {
        const s = line(
          Math.floor(Math.random() * 100),
          size,
          Math.random() < 0.5 ? 1 : 10,
        );
        if (fits(fleet, -1, s)) {
          fleet.push(s);
          placed = true;
          break;
        }
      }
      if (!placed) break;
    }
    if (fleet.length === 10) return fleet;
  }
}
