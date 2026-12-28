/**
 * Fix 14 R1: one in-app question window in place of the browser's own confirm / prompt boxes (they look like an error
 * from another program, and some browsers block them). `askYesNo` answers true / false, `askText` the typed text, or
 * null when the person cancels. Drawn by <QuestionHost /> (next to the toasts, so it is on every page).
 */
export interface AskQuestion {
  title: string; message?: string; confirmLabel?: string; cancelLabel?: string; tone?: 'danger' | 'primary';
  /** a text answer is wanted; `check` returns what is wrong with it, or '' */
  input?: { label: string; placeholder?: string; initial?: string; maxLength?: number; multiline?: boolean; readOnly?: boolean; check?: (v: string) => string };
}
export interface OpenAsk extends AskQuestion { id: number; done: (answer: string | null) => void }

let queue: OpenAsk[] = []; let nextId = 1; const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
export const subscribeAsk = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const currentAsk = (): OpenAsk | null => queue[0] || null;

function ask(q: AskQuestion): Promise<string | null> {
  return new Promise(resolve => {
    const id = nextId++;
    queue = [...queue, { ...q, id, done: answer => { if (!queue.some(x => x.id === id)) return; queue = queue.filter(x => x.id !== id); emit(); resolve(answer); } }];
    emit();
  });
}
export const askYesNo = async (q: Omit<AskQuestion, 'input'>): Promise<boolean> => (await ask(q)) !== null;
export const askText = (q: AskQuestion & { input: NonNullable<AskQuestion['input']> }): Promise<string | null> => ask(q);
