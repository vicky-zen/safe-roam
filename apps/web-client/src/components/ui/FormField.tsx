import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { FieldError, inputClass, LABEL_CLASS } from '../../lib/ui';

interface BaseFieldProps {
  label: string;
  error?: string;
  invalid?: boolean;
  hint?: string;
  wrapperClassName?: string;
}

export interface InputFieldProps
  extends BaseFieldProps,
    Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id?: string;
  endAdornment?: ReactNode;
}

export const InputField = forwardRef<HTMLInputElement, InputFieldProps>(function InputField(
  {
    label,
    error,
    invalid,
    hint,
    id,
    wrapperClassName = '',
    className = '',
    endAdornment,
    required,
    ...rest
  },
  ref
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const trimmedError = error?.trim() ? error : undefined;
  const isInvalid = Boolean(invalid || trimmedError);
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = trimmedError ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`space-y-1.5 ${wrapperClassName}`}>
      <label htmlFor={fieldId} className={LABEL_CLASS}>
        <span>
          {label}
          {required ? <span className="ml-0.5 text-sr-emergency-text" aria-hidden="true">*</span> : null}
        </span>
      </label>
      <div className="relative flex items-center">
        <input
          ref={ref}
          id={fieldId}
          required={required}
          aria-invalid={isInvalid}
          aria-describedby={describedBy}
          className={inputClass(isInvalid ? 'invalid' : undefined, `${endAdornment ? 'pr-12 ' : ''}${className}`)}
          {...rest}
        />
        {endAdornment && (
          <div className="absolute right-1.5 flex items-center">{endAdornment}</div>
        )}
      </div>
      {hint && (
        <p id={hintId} className="text-xs leading-relaxed text-sr-ink-muted [overflow-wrap:anywhere]">
          {hint}
        </p>
      )}
      {trimmedError && (
        <div id={errorId}>
          <FieldError message={trimmedError} />
        </div>
      )}
    </div>
  );
});

export interface TextareaFieldProps
  extends BaseFieldProps,
    Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  id?: string;
}

export const TextareaField = forwardRef<HTMLTextAreaElement, TextareaFieldProps>(
  function TextareaField(
    { label, error, invalid, hint, id, wrapperClassName = '', className = '', required, ...rest },
    ref
  ) {
    const generatedId = useId();
    const fieldId = id ?? generatedId;
    const trimmedError = error?.trim() ? error : undefined;
    const isInvalid = Boolean(invalid || trimmedError);
    const hintId = hint ? `${fieldId}-hint` : undefined;
    const errorId = trimmedError ? `${fieldId}-error` : undefined;
    const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

    return (
      <div className={`space-y-1.5 ${wrapperClassName}`}>
        <label htmlFor={fieldId} className={LABEL_CLASS}>
          <span>
            {label}
            {required ? <span className="ml-0.5 text-sr-emergency-text" aria-hidden="true">*</span> : null}
          </span>
        </label>
        <textarea
          ref={ref}
          id={fieldId}
          required={required}
          aria-invalid={isInvalid}
          aria-describedby={describedBy}
          className={inputClass(isInvalid ? 'invalid' : undefined, `min-h-[96px] resize-y ${className}`)}
          {...rest}
        />
        {hint && (
          <p id={hintId} className="text-xs leading-relaxed text-sr-ink-muted [overflow-wrap:anywhere]">
            {hint}
          </p>
        )}
        {trimmedError && (
          <div id={errorId}>
            <FieldError message={trimmedError} />
          </div>
        )}
      </div>
    );
  }
);

export interface SelectFieldProps
  extends BaseFieldProps,
    Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  id?: string;
  children: ReactNode;
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, error, invalid, hint, id, wrapperClassName = '', className = '', required, children, ...rest },
  ref
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const trimmedError = error?.trim() ? error : undefined;
  const isInvalid = Boolean(invalid || trimmedError);
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = trimmedError ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`space-y-1.5 ${wrapperClassName}`}>
      <label htmlFor={fieldId} className={LABEL_CLASS}>
        <span>
          {label}
          {required ? <span className="ml-0.5 text-sr-emergency-text" aria-hidden="true">*</span> : null}
        </span>
      </label>
      <select
        ref={ref}
        id={fieldId}
        required={required}
        aria-invalid={isInvalid}
        aria-describedby={describedBy}
        className={inputClass(isInvalid ? 'invalid' : undefined, className)}
        {...rest}
      >
        {children}
      </select>
      {hint && (
        <p id={hintId} className="text-xs leading-relaxed text-sr-ink-muted [overflow-wrap:anywhere]">
          {hint}
        </p>
      )}
      {trimmedError && (
        <div id={errorId}>
          <FieldError message={trimmedError} />
        </div>
      )}
    </div>
  );
});
