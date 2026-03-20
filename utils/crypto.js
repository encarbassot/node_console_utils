import { scryptSync, randomBytes } from 'node:crypto';

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function obfuscateEmail(email) {
  if (!email || !email.includes('@')) return email;
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `***@${domain}`;
  
  const keepChars = Math.min(3, Math.ceil(local.length / 3));
  return `${local.substring(0, keepChars)}***@${domain}`;
}
