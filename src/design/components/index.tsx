// Base UI components for Speedy Sip. Styles live in ../tokens.css (ss-* classes).
import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { useId } from 'react';
import { BRAND_ASSETS, COMPANY, REPAIR_STATUSES, type RepairStatus } from '../tokens';

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

/* Logo */
export function SwigLogo({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <img
      src={size > 160 ? BRAND_ASSETS.badgeLarge : size > 64 ? BRAND_ASSETS.badge : BRAND_ASSETS.badgeSmall}
      width={size}
      height={size}
      alt="Swig"
      className={className}
    />
  );
}

/* Button */
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'dark';
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'md' | 'lg';
  block?: boolean;
}
export function Button({ variant = 'primary', size = 'md', block, className, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx('ss-btn', `ss-btn-${variant}`, size === 'lg' && 'ss-btn-lg', block && 'ss-btn-block', className)}
      {...rest}
    />
  );
}

/* Card */
export function Card({ accent, className, ...rest }: HTMLAttributes<HTMLDivElement> & { accent?: boolean }) {
  return <div className={cx('ss-card', accent && 'ss-card-accent', className)} {...rest} />;
}

/* Status pills */
export function Pill({ tone = 'neutral', children }: { tone?: 'reported' | 'acknowledged' | 'planned' | 'fixed' | 'neutral'; children: ReactNode }) {
  return <span className={`ss-pill ss-pill-${tone}`}>{children}</span>;
}
export function RepairStatusPill({ status }: { status: RepairStatus }) {
  const s = REPAIR_STATUSES.find((x) => x.key === status) ?? REPAIR_STATUSES[0];
  return <span className={`ss-pill ${s.pill}`}>{s.label}</span>;
}

/* Form fields */
interface FieldWrap {
  label: string;
  hint?: string;
  error?: string;
}
function Field({ id, label, hint, error, children }: FieldWrap & { id: string; children: ReactNode }) {
  return (
    <div className="ss-field">
      <label className="ss-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint && !error && <span className="ss-hint">{hint}</span>}
      {error && <span className="ss-error">{error}</span>}
    </div>
  );
}
export function TextField({ label, hint, error, id, className, ...rest }: FieldWrap & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field id={fid} label={label} hint={hint} error={error}>
      <input id={fid} className={cx('ss-input', className)} aria-invalid={!!error} {...rest} />
    </Field>
  );
}
export function SelectField({
  label,
  hint,
  error,
  id,
  className,
  children,
  ...rest
}: FieldWrap & SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field id={fid} label={label} hint={hint} error={error}>
      <select id={fid} className={cx('ss-select', className)} aria-invalid={!!error} {...rest}>
        {children}
      </select>
    </Field>
  );
}
export function TextAreaField({ label, hint, error, id, className, ...rest }: FieldWrap & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field id={fid} label={label} hint={hint} error={error}>
      <textarea id={fid} className={cx('ss-textarea', className)} aria-invalid={!!error} {...rest} />
    </Field>
  );
}

/* Page header */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="ss-page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div style={{ display: 'flex', gap: 8 }}>{actions}</div>}
    </div>
  );
}

/* Stat card */
export function StatCard({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <Card>
      <div className="ss-stat-label">{label}</div>
      <div className="ss-stat-value">{value}</div>
      {note && <div className="ss-hint" style={{ marginTop: 4 }}>{note}</div>}
    </Card>
  );
}

/* Empty state */
export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="ss-empty">
      <SwigLogo size={64} />
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}

/* Proprietary footer */
export function ProprietaryFooter() {
  return (
    <footer className="ss-footer">
      <strong>{COMPANY.legalName} proprietary.</strong> Confidential information for internal use only. Do not copy or share
      outside {COMPANY.legalName}.
      <br />© {new Date().getFullYear()} {COMPANY.legalName}. Swig is a trademark of its owner, used under franchise.
    </footer>
  );
}
