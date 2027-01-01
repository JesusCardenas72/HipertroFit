/** "Arroz con pollo" → arroz-con-pollo, for the name of a file. '' when nothing is left of it. */
export const fileSlug = name => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '')
