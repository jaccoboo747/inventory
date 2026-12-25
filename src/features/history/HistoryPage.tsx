import { useMemo, useState } from 'react';
import { useStore } from '../../app/store-context';
import { useSubscription } from '../../app/useSubscription';
import { subscribeEvents } from '../../data/repo';
import { formatQuantity } from '../../domain/quantity';
import type { EventType } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { fmtDateTime } from '../../ui/format';
import { Chip } from '../../ui/Form';
import { Icon, type IconName } from '../../ui/Icon';
import { Card, EmptyState, Page, Section, pageStyles } from '../../ui/Page';
import s from './History.module.css';

const TYPES: EventType[] = ['added', 'consumed', 'discarded', 'edited', 'deleted'];
const ICONS: Record<EventType, IconName> = {
  added: 'plus',
  consumed: 'check',
  discarded: 'bin',
  edited: 'edit',
  deleted: 'trash',
};

export function HistoryPage() {
  const { ctx } = useStore();
  const [type, setType] = useState<EventType | null>(null);
  const sub = useMemo(() => subscribeEvents(ctx.hid, 50, type ?? undefined), [ctx.hid, type]);
  const { rows, loaded, error } = useSubscription(sub);

  return (
    <Page title={sk.history.title}>
      <div className={s.filters} role="group" aria-label="Filter typu">
        <Chip pressed={type === null} onClick={() => setType(null)}>
          {sk.history.all}
        </Chip>
        {TYPES.map((t) => (
          <Chip key={t} pressed={type === t} onClick={() => setType(t)}>
            {sk.history.types[t]}
          </Chip>
        ))}
      </div>
      <Section title={sk.history.lastN}>
        {error ? (
          <EmptyState icon="alert" title={sk.errors.generic} />
        ) : !loaded ? (
          <p style={{ color: 'var(--text-3)' }}>{sk.common.loading}</p>
        ) : rows.length === 0 ? (
          <EmptyState icon="history" title={sk.history.empty} />
        ) : (
          <Card>
            <ul className={pageStyles.list}>
              {rows.map((e) => (
                <li key={e.id} className={s.row}>
                  <span className={[s.icon, s[e.type]].join(' ')} aria-hidden="true">
                    <Icon name={ICONS[e.type]} size={20} />
                  </span>
                  <div className={s.main}>
                    <p className={s.name}>{e.productName}</p>
                    <p className={s.meta}>
                      {sk.history.types[e.type]} · {fmtDateTime(e.at)}
                      {e.byEmail && e.byEmail !== ctx.email && ` · ${e.byEmail}`}
                    </p>
                  </div>
                  <span className={s.qty}>{formatQuantity(e.quantity, e.unit)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </Section>
    </Page>
  );
}
