import React from 'react';
import { fromDateInputValue, fromDateTimeInputValue, toDateInputValue, toDateTimeInputValue } from '../../lib/dateField';

/**
 * Fix 9 C2 (W4): a real date (or date + time) picker for a value kept in the job's date format.
 * An old typed value that cannot be read is shown under the picker so nothing is lost.
 */
export const DateTimeField: React.FC<{
  value: string;
  onChange: (v: string) => void;
  withTime?: boolean;
  className?: string;
  id?: string;
  ariaLabel?: string;
  disabled?: boolean;
}> = ({ value, onChange, withTime, className, id, ariaLabel, disabled }) => {
  const inputValue = withTime ? toDateTimeInputValue(value) : toDateInputValue(value);
  const unreadable = String(value || '').trim() && !inputValue;
  return (
    <div>
      <input
        id={id}
        aria-label={ariaLabel}
        type={withTime ? 'datetime-local' : 'date'}
        disabled={disabled}
        value={inputValue}
        onChange={e => onChange(withTime ? fromDateTimeInputValue(e.target.value) : fromDateInputValue(e.target.value))}
        className={className}
        data-date-picker={withTime ? 'datetime' : 'date'}
      />
      {unreadable && (
        <p className="mt-0.5 text-[10px] text-amber-300">Saved as "{value}" — pick the date again to correct it.</p>
      )}
    </div>
  );
};

export default DateTimeField;
