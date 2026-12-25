import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useToday } from '../../app/hooks';
import { useWarnDays } from '../../app/preferences';
import { useReadySession } from '../../app/session-context';
import { useStore } from '../../app/store-context';
import { useSubscription } from '../../app/useSubscription';
import { isStandalone, signOut } from '../../data/auth';
import { fetchEverything, subscribeEvents } from '../../data/repo';
import { buildJsonExport, itemsToCsv } from '../../domain/export';
import { addDurationMedianMs, countExpired, discardShare } from '../../domain/metrics';
import { formatNumber } from '../../domain/quantity';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import { Stepper } from '../../ui/Form';
import { Icon } from '../../ui/Icon';
import { Card, Page, Section } from '../../ui/Page';
import { useToast } from '../../ui/toast-context';
import { OFF_ATTRIBUTION } from '../catalog/openFoodFacts';
import s from './Settings.module.css';

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function SettingsPage() {
  const session = useReadySession();
  const store = useStore();
  const toast = useToast();
  const today = useToday();
  const [warnDays, setWarnDays] = useWarnDays();
  const [exporting, setExporting] = useState(false);
  const [persisted, setPersisted] = useState<boolean | null>(null);

  const eventsSub = useMemo(() => subscribeEvents(store.ctx.hid, 500), [store.ctx.hid]);
  const { rows: events } = useSubscription(eventsSub);

  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted, () => setPersisted(null));
  }, []);

  const median = addDurationMedianMs(events);
  const share = discardShare(events);
  const expired = countExpired(store.items, today);

  const exportData = (kind: 'json' | 'csv') => {
    setExporting(true);
    fetchEverything(store.ctx.hid)
      .then((d) => {
        const stamp = today;
        if (kind === 'json') {
          download(
            `inventar-${stamp}.json`,
            buildJsonExport({
              exportedAt: new Date().toISOString(),
              household: { id: session.hid, name: session.householdName },
              ...d,
            }),
            'application/json',
          );
        } else {
          download(
            `inventar-${stamp}.csv`,
            itemsToCsv(
              d.items,
              new Map(d.products.map((p) => [p.id, p])),
              new Map(d.categories.map((c) => [c.id, c])),
              new Map(d.locations.map((l) => [l.id, l])),
            ),
            'text/csv;charset=utf-8',
          );
        }
      })
      .catch((e: unknown) => {
        console.error(e);
        toast(sk.settings.exportFailed, { kind: 'error' });
      })
      .finally(() => setExporting(false));
  };

  const user = session.user;
  const initial = (user.displayName ?? user.email).charAt(0).toUpperCase();

  return (
    <Page title={sk.settings.title}>
      <Section title={sk.settings.account}>
        <Card>
          <div className={s.row}>
            <span className={s.avatar} aria-hidden="true">
              {initial}
            </span>
            <div className={s.grow}>
              <p className={s.title}>{user.displayName ?? user.email}</p>
              <p className={s.sub}>{user.email}</p>
            </div>
          </div>
          <div className={s.row}>
            <Icon name="box" />
            <div className={s.grow}>
              <p className={s.title}>{sk.settings.household}</p>
              <p className={s.sub}>{session.householdName}</p>
            </div>
          </div>
          <div className={s.row}>
            <Button variant="secondary" block icon="logout" onClick={() => void signOut()}>
              {sk.auth.signOut}
            </Button>
          </div>
        </Card>
      </Section>

      <Section title={sk.catalog.title}>
        <Card>
          <Link to="/catalog" className={s.row} style={{ textDecoration: 'none', color: 'inherit' }}>
            <Icon name="box" />
            <div className={s.grow}>
              <p className={s.title}>{sk.catalog.link}</p>
              <p className={s.sub}>{sk.catalog.count(store.products.length)}</p>
            </div>
            <Icon name="chevronRight" />
          </Link>
          <Link to="/shared-catalog" className={s.row} style={{ textDecoration: 'none', color: 'inherit' }}>
            <Icon name="user" />
            <div className={s.grow}>
              <p className={s.title}>{sk.shared.link}</p>
              <p className={s.sub}>{sk.catalog.count(store.shared.length)}</p>
            </div>
            <Icon name="chevronRight" />
          </Link>
        </Card>
      </Section>

      <Section title={sk.settings.warnDays}>
        <Card>
          <div className={s.row}>
            <div className={s.grow}>
              <p className={s.sub}>{sk.settings.warnDaysHelp}</p>
            </div>
            <div className={s.warnInput}>
              <Stepper label={sk.settings.warnDaysUnit} value={warnDays} min={0} max={90} onChange={setWarnDays} />
            </div>
          </div>
        </Card>
      </Section>

      <Section title={sk.settings.metrics}>
        <div className={s.metrics}>
          <div className={s.metric}>
            <span className={s.metricValue}>{median === null ? '—' : `${formatNumber(Math.round(median / 100) / 10)} s`}</span>
            <span className={s.metricLabel}>{sk.settings.medianAdd}</span>
          </div>
          <div className={s.metric}>
            <span className={s.metricValue} style={expired ? { color: 'var(--danger)' } : undefined}>
              {expired}
            </span>
            <span className={s.metricLabel}>{sk.settings.expiredNow}</span>
          </div>
          <div className={s.metric}>
            <span className={s.metricValue}>{share === null ? '—' : `${Math.round(share * 100)} %`}</span>
            <span className={s.metricLabel}>{sk.settings.discardShare}</span>
          </div>
        </div>
        <p className={s.help}>{sk.settings.metricsHelp}</p>
      </Section>

      <Section title={sk.settings.export}>
        <Card>
          <div className={s.row}>
            <p className={s.sub}>{sk.settings.exportHelp}</p>
          </div>
          <div className={s.buttons}>
            <Button variant="secondary" icon="download" disabled={exporting} onClick={() => exportData('json')}>
              {sk.settings.exportJson}
            </Button>
            <Button variant="secondary" icon="download" disabled={exporting} onClick={() => exportData('csv')}>
              {sk.settings.exportCsv}
            </Button>
          </div>
        </Card>
      </Section>

      <Section title={sk.settings.camera}>
        <Card>
          <div className={s.row}>
            <Icon name="camera" />
            <p className={s.sub}>{sk.settings.cameraHelp}</p>
          </div>
          <ul className={s.steps}>
            <li>{sk.settings.cameraIos}</li>
            <li>{sk.settings.cameraAndroid}</li>
          </ul>
        </Card>
      </Section>

      <Section title={sk.settings.install}>
        <Card>
          {isStandalone() ? (
            <div className={s.row}>
              <Icon name="check" />
              <p className={s.sub}>{sk.settings.installed}</p>
            </div>
          ) : (
            <>
              <div className={s.row}>
                <Icon name="phone" />
                <p className={s.title}>{sk.settings.install}</p>
              </div>
              <ul className={s.steps}>
                <li>{sk.settings.installIos}</li>
                <li>{sk.settings.installAndroid}</li>
              </ul>
            </>
          )}
        </Card>
      </Section>

      <Section title={sk.settings.about}>
        <Card>
          <div className={s.row}>
            <Icon name="info" />
            <div className={s.grow}>
              <p className={s.sub}>
                {OFF_ATTRIBUTION}{' '}
                <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener noreferrer">
                  openfoodfacts.org
                </a>
              </p>
            </div>
          </div>
          {persisted !== null && (
            <div className={s.row}>
              <Icon name="cloudOff" />
              <p className={s.sub}>{persisted ? sk.settings.storagePersisted : sk.settings.storageNotPersisted}</p>
            </div>
          )}
          <div className={s.row}>
            <span className={s.grow}>{sk.settings.version}</span>
            <span className={s.sub}>{import.meta.env.VITE_APP_VERSION ?? '—'}</span>
          </div>
        </Card>
      </Section>
    </Page>
  );
}
