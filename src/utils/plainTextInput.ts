/**
 * Settings for ordinary (non-secret) text boxes such as seal numbers and container numbers.
 * They make sure the browser and password managers treat the box as normal text:
 * it is never a "password" box, never offered a saved password, and typing / paste / autofill work.
 */
export const PLAIN_TEXT_INPUT_PROPS = {
  type: 'text' as const,
  autoComplete: 'off',
  autoCapitalize: 'characters' as const,
  spellCheck: false,
  inputMode: 'text' as const,
  'data-lpignore': 'true',
  'data-1p-ignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
};
