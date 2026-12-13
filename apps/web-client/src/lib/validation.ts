export type FieldErrors<K extends string = string> = Partial<Record<K, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[1-9]\d{6,14}$/;

export function normalizePhone(raw: string): string {
  return raw.replace(/[\s()-]/g, '').trim();
}

export function validateEmail(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return 'Email address is required.';
  if (!EMAIL_RE.test(trimmed)) return 'Enter a valid email address (e.g. name@example.com).';
  return undefined;
}

export function validatePhone(value: string, required = true): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return required ? 'Mobile number is required.' : undefined;
  const compact = normalizePhone(trimmed);
  if (!PHONE_RE.test(compact)) {
    return 'Enter a valid phone number with country code (e.g. +91 98450 21904).';
  }
  return undefined;
}

export function validateStrongPassword(value: string, label = 'Password'): string | undefined {
  if (!value) return `${label} is required.`;
  if (value.length < 8) return `${label} must be at least 8 characters long.`;
  if (!/[A-Z]/.test(value)) return `${label} must include at least one uppercase letter.`;
  if (!/[0-9]/.test(value)) return `${label} must include at least one number.`;
  return undefined;
}

export function validateLoginPassword(value: string): string | undefined {
  if (!value) return 'Password is required.';
  if (value.length < 6) return 'Password must be at least 6 characters long.';
  return undefined;
}

export function validateFullName(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return 'Full name is required.';
  if (trimmed.length < 2) return 'Enter at least 2 characters for the name.';
  if (trimmed.length > 80) return 'Name must be 80 characters or fewer.';
  return undefined;
}

export function validateDestination(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter a destination before starting monitoring.';
  if (trimmed.length < 2) return 'Destination must be at least 2 characters.';
  if (trimmed.length > 160) return 'Destination must be 160 characters or fewer.';
  return undefined;
}

export function validateContactForm(input: {
  name: string;
  phone: string;
  email: string;
  requirePhone?: boolean;
}): FieldErrors<'name' | 'phone' | 'email'> {
  const errors: FieldErrors<'name' | 'phone' | 'email'> = {};
  const nameErr = validateFullName(input.name);
  if (nameErr) errors.name = nameErr;

  const hasPhone = normalizePhone(input.phone).replace(/^\+91$/, '').length > 0;
  const hasEmail = input.email.trim().length > 0;

  if (input.requirePhone && !hasPhone) {
    errors.phone = 'Mobile number is required for emergency SMS escalation.';
  } else if (hasPhone) {
    const phoneErr = validatePhone(input.phone, false);
    if (phoneErr) errors.phone = phoneErr;
  } else if (!hasEmail) {
    errors.phone = 'Provide a mobile number or an email address.';
  }

  if (hasEmail) {
    const emailErr = validateEmail(input.email);
    if (emailErr) errors.email = emailErr;
  }

  return errors;
}

export function validateCheckinForm(input: {
  deadline: string;
  note: string;
  contactIds: string[];
}): FieldErrors<'deadline' | 'note' | 'contacts'> {
  const errors: FieldErrors<'deadline' | 'note' | 'contacts'> = {};
  if (!input.deadline) {
    errors.deadline = 'Select an arrival deadline.';
  } else {
    const ts = new Date(input.deadline).getTime();
    if (!Number.isFinite(ts) || ts <= Date.now() + 60_000) {
      errors.deadline = 'Arrival deadline must be at least 1 minute in the future.';
    }
  }
  if (input.note.trim().length > 500) {
    errors.note = 'Context note must be 500 characters or fewer.';
  }
  if (input.contactIds.length === 0) {
    errors.contacts = 'Select at least one trusted contact to notify if missed.';
  }
  return errors;
}

export function validateZoneForm(input: {
  title: string;
  description: string;
  category: string;
}): FieldErrors<'title' | 'description' | 'category'> {
  const errors: FieldErrors<'title' | 'description' | 'category'> = {};
  const title = input.title.trim();
  const desc = input.description.trim();
  if (!title) {
    errors.title = 'Add a short title describing the location or hazard.';
  } else if (title.length < 4) {
    errors.title = 'Title must be at least 4 characters.';
  } else if (title.length > 100) {
    errors.title = 'Title must be 100 characters or fewer.';
  }

  if (!desc) {
    errors.description = 'Add factual details so others can route safely.';
  } else if (desc.length < 10) {
    errors.description = 'Details must be at least 10 characters.';
  } else if (desc.length > 1000) {
    errors.description = 'Details must be 1000 characters or fewer.';
  }

  if (!input.category) {
    errors.category = 'Choose a safety category.';
  }
  return errors;
}

export function validateEvidenceNote(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter details to save an encrypted note.';
  if (trimmed.length < 3) return 'Evidence note must be at least 3 characters.';
  if (trimmed.length > 2000) return 'Evidence note must be 2000 characters or fewer.';
  return undefined;
}
