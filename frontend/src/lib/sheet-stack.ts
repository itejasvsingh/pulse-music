/** Open sheets, newest last, so Android's Back can close the top one wherever it was opened. */
export interface OpenSheet {
  close: () => void;
}

let sheets: readonly OpenSheet[] = [];
const listeners = new Set<() => void>();

function update(next: readonly OpenSheet[]) {
  sheets = next;
  for (const listener of listeners) listener();
}

export function registerSheet(sheet: OpenSheet): () => void {
  update([...sheets, sheet]);
  return () => update(sheets.filter((s) => s !== sheet));
}

export const getOpenSheets = () => sheets;

export function subscribeToSheets(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
