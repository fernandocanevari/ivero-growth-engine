// Texto "N marcas" enviado ao Asaas (singular para 1 marca).
export function brandsLabel(n: number): string {
  return n === 1 ? "1 marca" : `${n} marcas`;
}
