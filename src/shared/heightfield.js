// Ground height on a lattice of Int16 centimetres. Each cell is two triangles:
// a(i,j) b(i+1,j) c(i,j+1) d(i+1,j+1); u+v <= 1 uses a,b,c, otherwise d,c,b.
// The lattice is nx nodes wide (west to east) and nz deep (north to south), stored row by row.
// lx, lz are metres from the grid's north-west corner, clamped to the grid. Result in metres.
export function latticeHeight(cm, nx, step, lx, lz, nz = nx) {
  const x = Math.min(Math.max(lx, 0), (nx - 1) * step) / step;
  const z = Math.min(Math.max(lz, 0), (nz - 1) * step) / step;
  const i = Math.min(Math.floor(x), nx - 2);
  const j = Math.min(Math.floor(z), nz - 2);
  const u = x - i;
  const v = z - j;
  const a = cm[j * nx + i];
  const b = cm[j * nx + i + 1];
  const c = cm[(j + 1) * nx + i];
  if (u + v <= 1) return (a + u * (b - a) + v * (c - a)) / 100;
  const d = cm[(j + 1) * nx + i + 1];
  return (d + (1 - u) * (c - d) + (1 - v) * (b - d)) / 100;
}
