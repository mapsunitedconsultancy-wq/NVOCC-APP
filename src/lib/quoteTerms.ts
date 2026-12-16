/**
 * Round 11c fix 4 (E4): wording of a printed quote.
 *  - Free time: the standard terms say "free time stated on this quotation". When the quote has free days, the sentence names
 *    them; when it has none, the sentence is changed so it never points at a free time that is not on the quote.
 *  - GST: charges on a quote are GST extra unless the quote itself says taxes are included.
 */
export function quoteTermsText(body: string, freeDaysPod: number | string | null | undefined): string {
  const days = Number(freeDaysPod);
  const hasFree = Number.isFinite(days) && days > 0;
  let lines = String(body || '').split('\n');
  if (hasFree) {
    const plural = days === 1 ? 'day' : 'days';
    lines = lines.map(l => l
      .replace(/the free time stated on this quotation/gi, `the ${days} calendar ${plural} free time at POD on this quotation`)
      .replace(/free time at POD as stated on this quotation/gi, `Free time at POD: ${days} calendar ${plural}`));
  } else {
    lines = lines
      .map(l => l.replace(/ beyond the free time stated on this quotation/gi, ''))
      // a clause that only points at a free time the quote does not have is left out
      .filter(l => !/free time at POD as stated on this quotation/i.test(l) && !/free time stated on this quotation/i.test(l));
  }
  // keep "1. 2. 3." numbering continuous after a line was left out
  let n = 0;
  return lines.map(l => (/^\s*\d+\.\s/.test(l) ? l.replace(/^(\s*)\d+\.\s/, (_m, sp: string) => `${sp}${++n}. `) : l)).join('\n');
}

/** True when the quote's own text says taxes are already included in the amounts. */
export function quoteSaysTaxIncluded(...texts: Array<string | null | undefined>): boolean {
  return texts.some(t => /(inclusive of|including|incl\.?)\s+(gst|taxes?)|(gst|taxes?)\s+(is\s+|are\s+)?(included|inclusive)/i.test(String(t || '')));
}

export const GST_EXTRA_LINE = 'GST extra as applicable.';
