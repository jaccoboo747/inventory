import { useId, useState } from 'react';
import { addDays, addMonths, formatDateSk, isIsoDate, parseUserDate } from '../../domain/dates';
import type { IsoDate } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { Chip } from '../../ui/Form';
import { Icon } from '../../ui/Icon';
import s from './AddItem.module.css';

/**
 * Expiry date input: quick picks, typing DD.MM.RRRR / MM.RRRR, or the native
 * date picker. `value` null means "no date".
 */
export function DateField({
  value,
  onChange,
  today,
  label = sk.add.expires,
  allowNone = true,
  quickPicks = true,
  autoFocus,
}: {
  value: IsoDate | null;
  onChange: (v: IsoDate | null) => void;
  today: IsoDate;
  label?: string;
  allowNone?: boolean;
  quickPicks?: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(value ? formatDateSk(value) : '');
  const [error, setError] = useState<string | null>(null);
  const [noneChosen, setNoneChosen] = useState(false);
  // Value we last showed as text; when the parent changes it, re-sync the text.
  const [shown, setShown] = useState<IsoDate | null>(value);
  if (value !== shown) {
    setShown(value);
    setText(value ? formatDateSk(value) : '');
    setError(null);
  }

  const set = (v: IsoDate | null) => {
    setShown(v);
    setText(v ? formatDateSk(v) : '');
    setError(null);
    setNoneChosen(v === null);
    onChange(v);
  };

  const commitText = (raw: string) => {
    if (!raw.trim()) {
      setError(null);
      if (value !== null) {
        setShown(null);
        onChange(null);
      }
      return;
    }
    const parsed = parseUserDate(raw);
    if (!parsed) {
      setError(sk.add.dateInvalid);
      return;
    }
    set(parsed);
  };

  const quick: { label: string; v: IsoDate }[] = [
    { label: sk.add.plus7, v: addDays(today, 7) },
    { label: sk.add.plus1m, v: addMonths(today, 1) },
    { label: sk.add.plus6m, v: addMonths(today, 6) },
    { label: sk.add.plus1y, v: addMonths(today, 12) },
  ];

  return (
    <div className={s.dateField}>
      <label className={s.label} htmlFor={id}>
        {label}
      </label>
      <div className={s.dateInputRow}>
        <input
          id={id}
          className={s.input}
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="done"
          placeholder={sk.add.datePlaceholder}
          value={text}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            setText(e.target.value);
            // Commit as soon as a complete date has been typed.
            const p = parseUserDate(e.target.value);
            if (p && /^\d{1,2}[./-]\s?\d{1,2}[./-]\s?\d{4}$|^\d{1,2}[./-]\d{4}$|^\d{4}-\d{2}-\d{2}$/.test(e.target.value.trim())) {
              setShown(p);
              setError(null);
              setNoneChosen(false);
              onChange(p);
            }
          }}
          onBlur={(e) => commitText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitText(e.currentTarget.value);
            }
          }}
        />
        <label className={s.calendarBtn} title={sk.add.datePick}>
          <Icon name="calendar" />
          <span className="visually-hidden">{sk.add.datePick}</span>
          <input
            type="date"
            className={s.nativeDate}
            value={value && isIsoDate(value) ? value : ''}
            min="2000-01-01"
            max="2099-12-31"
            onChange={(e) => {
              if (e.target.value) set(e.target.value);
            }}
            onClick={(e) => {
              try {
                e.currentTarget.showPicker?.();
              } catch {
                /* not supported: the input itself opens the picker */
              }
            }}
          />
        </label>
      </div>
      <span id={`${id}-hint`} className={error ? s.error : s.hint} role={error ? 'alert' : undefined}>
        {error ?? (value ? `= ${formatDateSk(value)}` : allowNone ? sk.expiry.none : '')}
      </span>
      {(quickPicks || allowNone) && (
      <div className={s.chips}>
        {quickPicks && quick.map((q) => (
          <Chip key={q.label} pressed={value === q.v} onClick={() => set(q.v)}>
            {q.label}
          </Chip>
        ))}
        {allowNone && (
          <Chip pressed={value === null && noneChosen} onClick={() => set(null)}>
            {sk.add.noDate}
          </Chip>
        )}
      </div>
      )}
    </div>
  );
}
