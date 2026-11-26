import { MOBILE_REGEX } from './constants';

export const PHONE_MESSAGE = 'Enter 10 digits starting with 6, 7, 8 or 9';

export const tenDigits = (value) => String(value ?? '').replace(/\D/g, '').slice(0, 10);

export const phoneInputProps = { maxLength: 10, inputMode: 'numeric', autoComplete: 'tel' };

export const bindPhone = (register, name, errors, { required = false, hint = '10 digits' } = {}) => {
  const field = register(name, {
    required: required ? 'Required' : false,
    setValueAs: (value) => tenDigits(value),
    validate: (value) => {
      const digits = tenDigits(value);
      if (!digits) return required ? 'Required' : true;
      return MOBILE_REGEX.test(digits) || PHONE_MESSAGE;
    },
  });
  return {
    ...field,
    onChange: (event) => {
      event.target.value = tenDigits(event.target.value);
      field.onChange(event);
    },
    inputProps: phoneInputProps,
    error: Boolean(errors?.[name]),
    helperText: errors?.[name]?.message || hint,
  };
};
