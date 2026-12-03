// Nombres sugeridos para las jugadas.
// - Descriptivo: formación + concepto ("Trips Der Smash")
// - En clave: una palabra para cantarla en la cancha sin que la defensa entienda

export const CODENAMES = [
  // Animales
  'Tiburón', 'Halcón', 'Cóndor', 'Puma', 'Yaguareté', 'Carpincho', 'Zorro', 'Lobo', 'Ñandú', 'Tero',
  'Hornero', 'Pingüino', 'Orca', 'Yacaré', 'Guanaco', 'Vicuña', 'Tucán', 'Colibrí', 'Mulita', 'Peludo',
  // Clima
  'Rayo', 'Trueno', 'Tormenta', 'Granizo', 'Pampero', 'Zonda', 'Ciclón', 'Niebla', 'Relámpago', 'Huracán',
  // Comida
  'Asado', 'Mate', 'Alfajor', 'Empanada', 'Choripán', 'Locro', 'Medialuna', 'Dulce', 'Fainá', 'Milanesa',
  // Lugares
  'Bariloche', 'Mendoza', 'Rosario', 'Salta', 'Ushuaia', 'Iguazú', 'Tandil', 'Calafate', 'Jujuy', 'Córdoba',
  // Varios
  'Tango', 'Bandoneón', 'Gaucho', 'Boleadora', 'Fileteo', 'Malbec', 'Aconcagua', 'Glaciar', 'Volcán', 'Brújula',
]

// Generador de números al azar con semilla (para que "Otra opción" sea reproducible)
export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const newSeed = () => Math.floor(Math.random() * 2 ** 31)

// Palabra en clave al azar, evitando las que ya se usan en el playbook
export function randomCodename(exclude = [], random = Math.random) {
  const used = new Set(exclude.map(s => s.toLowerCase()))
  const free = CODENAMES.filter(c => !used.has(c.toLowerCase()))
  const pool = free.length ? free : CODENAMES
  return pool[Math.floor(random() * pool.length)]
}
