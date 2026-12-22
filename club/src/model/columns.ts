/** Puts cards of different heights into columns: each card goes to the column that is the shortest so far. */
export function intoColumns<T>(cards: readonly T[], count: number, heightOf: (card: T) => number): T[][] {
  const columns = Array.from({ length: count }, () => ({ height: 0, cards: [] as T[] }));
  for (const card of cards) {
    const shortest = columns.reduce((best, column) => (column.height < best.height ? column : best));
    shortest.cards.push(card);
    shortest.height += heightOf(card);
  }
  return columns.map((column) => column.cards);
}
