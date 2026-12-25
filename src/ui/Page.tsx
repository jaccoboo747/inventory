import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { IconButton } from './Button';
import { Icon, type IconName } from './Icon';
import { sk } from '../i18n/sk';
import type { ExpiryState } from '../domain/types';
import s from './Page.module.css';

export const pageStyles = s;

export function Page({
  title,
  back,
  actions,
  children,
}: {
  title: string;
  back?: boolean | string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <main className={s.page}>
      <header className={[s.header, back && s.headerBack].filter(Boolean).join(' ')}>
        {back && (
          <IconButton
            icon="chevronLeft"
            label={sk.common.back}
            onClick={() => {
              if (typeof back === 'string') void navigate(back);
              else if (window.history.length > 1) void navigate(-1);
              else void navigate('/');
            }}
          />
        )}
        <h1 className={s.title}>{title}</h1>
        {actions && <div className={s.actions}>{actions}</div>}
      </header>
      {children}
    </main>
  );
}

export function Section({ title, children, aside }: { title?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className={s.section}>
      {title && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 className={s.sectionTitle}>{title}</h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Card({ children, pad, className }: { children: ReactNode; pad?: boolean; className?: string }) {
  return <div className={[s.card, pad && s.cardPad, className].filter(Boolean).join(' ')}>{children}</div>;
}

export function EmptyState({
  icon = 'box',
  title,
  text,
  children,
}: {
  icon?: IconName;
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <div className={s.empty}>
      <div className={s.emptyIcon}>
        <Icon name={icon} size={34} />
      </div>
      <p className={s.emptyTitle}>{title}</p>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

export function ExpiryBadge({ state, label }: { state: ExpiryState; label: string }) {
  const srPrefix =
    state === 'expired' ? sk.expiry.expired : state === 'soon' ? sk.expiry.soon : undefined;
  return (
    <span className={[s.badge, s[state]].join(' ')}>
      {srPrefix && state === 'expired' && label !== sk.expiry.expired ? (
        <span className="visually-hidden">{srPrefix}: </span>
      ) : null}
      {label}
    </span>
  );
}
