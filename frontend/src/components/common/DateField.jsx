import { useEffect, useRef, useState } from 'react';
import { Box, InputAdornment, TextField } from '@mui/material';
import CalendarTodayIcon from '@mui/icons-material/CalendarToday';
import { displayToIso, isCompleteIso, isoToDisplay, maskDateInput } from '../../utils/dateFormat';

const shownFromValue = (value) => {
  if (!value) return '';
  if (isCompleteIso(value)) return isoToDisplay(value);
  return maskDateInput(value);
};

const DateField = ({
  value,
  onChange,
  onBlur,
  min,
  max,
  error,
  helperText,
  propagateDraft = false,
  placeholder = 'dd/mm/yyyy',
  inputProps,
  InputProps,
  InputLabelProps,
  ...rest
}) => {
  const incoming = value == null ? '' : String(value);
  const [text, setText] = useState(() => shownFromValue(incoming));
  const [localError, setLocalError] = useState('');
  const emitted = useRef(incoming);

  useEffect(() => {
    if (incoming === emitted.current) return;
    emitted.current = incoming;
    setText(shownFromValue(incoming));
    setLocalError('');
  }, [incoming]);

  const publish = (next) => {
    if (next === emitted.current) return;
    emitted.current = next;
    onChange?.(next);
  };

  const commit = (nextText) => {
    setText(nextText);
    if (!nextText) {
      setLocalError('');
      publish('');
      return;
    }
    const iso = nextText.length === 10 ? displayToIso(nextText) : '';
    const minIso = min ? String(min).slice(0, 10) : '';
    const maxIso = max ? String(max).slice(0, 10) : '';
    if (iso && (!minIso || iso >= minIso) && (!maxIso || iso <= maxIso)) {
      setLocalError('');
      publish(iso);
      return;
    }
    if (nextText.length === 10) {
      if (!iso) setLocalError('Use a real date as dd/mm/yyyy');
      else if (minIso && iso < minIso) setLocalError('That date is too early');
      else setLocalError('That date is too late');
    } else {
      setLocalError('');
    }
    publish(propagateDraft ? nextText : '');
  };

  return (
    <TextField
      {...rest}
      value={text}
      placeholder={placeholder}
      onChange={(event) => commit(maskDateInput(event.target.value))}
      onBlur={(event) => {
        if (text && !displayToIso(text)) setLocalError('Use dd/mm/yyyy');
        onBlur?.(event);
      }}
      error={Boolean(error) || Boolean(localError)}
      helperText={localError || helperText}
      InputLabelProps={{ shrink: true, ...InputLabelProps }}
      inputProps={{ inputMode: 'numeric', maxLength: 10, autoComplete: 'off', ...inputProps }}
      InputProps={{
        ...InputProps,
        endAdornment: (
          <InputAdornment position="end">
            <Box sx={{ position: 'relative', width: 24, height: 24, display: 'grid', placeItems: 'center' }}>
              <CalendarTodayIcon sx={{ fontSize: 18, color: 'text.secondary' }} />
              <Box
                component="input"
                type="date"
                aria-label="Open calendar"
                value={displayToIso(text) || ''}
                min={min || undefined}
                max={max || undefined}
                disabled={rest.disabled}
                onChange={(event) => {
                  if (event.target.value) commit(isoToDisplay(event.target.value));
                }}
                sx={{
                  position: 'absolute',
                  inset: 0,
                  opacity: 0,
                  cursor: rest.disabled ? 'default' : 'pointer',
                  border: 0,
                  p: 0,
                }}
              />
            </Box>
            {InputProps?.endAdornment}
          </InputAdornment>
        ),
      }}
    />
  );
};

export default DateField;
