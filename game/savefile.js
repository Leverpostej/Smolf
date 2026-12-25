// Save export and import as a file the player keeps (menu buttons). DOM glue around save.js.
import { save } from './save.js';

/** Downloads every saved result as smolf-save.json. Returns a status line for the menu. */
export function downloadSave() {
  const blob = new Blob([save.exportAll()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'smolf-save.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return 'Save exported as smolf-save.json';
}

/** Merges a chosen save file in. Returns { ok, text } with a status line for the menu. */
export async function importSaveFile(file) {
  try {
    const n = save.importAll(await file.text());
    return { ok: true, text: `Imported ${n} saved result${n === 1 ? '' : 's'}.` };
  } catch (e) {
    return { ok: false, text: e.message };
  }
}
