import React, { Suspense, lazy } from 'react';
import type { AiDocKind, AiFields } from '../../../supabase/functions/_shared/aiSchemas';
import type { FileRef } from '../../lib/fileStore';

/** Fix 13 A4 / R10: the reading code (schemas, free reader, mapping rules, review panel) loads only when a button is shown. */
const Inner = lazy(() => import('./AiReadButtonInner'));

export interface AcceptedRead {
  docKind: AiDocKind;
  /** only what the person accepted; everything else is null */
  fields: AiFields;
  acceptedCount: number;
  /** fields that were found but left (amber / red not accepted) */
  leftCount: number;
  method: 'ai' | 'text';
  /** file name */
  source: string;
  file: File | null;
  fileRef?: FileRef;
  /** the mapping rules (src/lib/aiRead.ts), already loaded with the reading */
  lib: typeof import('../../lib/aiRead');
}

export interface AiReadButtonProps {
  docKind: AiDocKind;
  label: string;
  onAccepted: (read: AcceptedRead) => void;
  /** storage folder + record the uploaded file belongs to (only used when AI is on) */
  module?: string;
  recordId?: string;
  /** a file that is already there (Vault, SI upload): read it instead of asking for one */
  existing?: { file?: File | null; ref?: FileRef | null; getFile?: () => Promise<File | null> } | null;
  className?: string;
  disabled?: boolean;
  disabledReason?: string;
  /** hide the one-line note under the button */
  compact?: boolean;
}

export const AiReadButton: React.FC<AiReadButtonProps> = props => (
  <Suspense fallback={<div className="h-9" aria-hidden />}><Inner {...props} /></Suspense>
);
export default AiReadButton;
