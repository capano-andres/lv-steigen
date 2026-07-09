export function normalizarTexto(texto) {
  if (!texto) return '';
  return texto
    .toString()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Busca en un mapa {texto: valor} la entrada cuya key normalizada coincide con `texto`.
export function buscarPorTextoNormalizado(mapa, texto) {
  if (!mapa || !texto) return undefined;
  const norm = normalizarTexto(texto);
  return Object.entries(mapa).find(([key]) => normalizarTexto(key) === norm);
}
