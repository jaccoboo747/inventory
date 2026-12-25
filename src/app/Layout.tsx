import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { isPermissionDenied, onWriteError } from '../data/repo';
import { sk } from '../i18n/sk';
import { Button } from '../ui/Button';
import { Icon, type IconName } from '../ui/Icon';
import { useToast } from '../ui/toast-context';
import { useOnline } from './hooks';
import { useStore } from './store-context';
import s from './Layout.module.css';

const tabs: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: sk.nav.inventory, icon: 'box' },
  { to: '/categories', label: sk.nav.categories, icon: 'tag' },
  { to: '/history', label: sk.nav.history, icon: 'history' },
  { to: '/settings', label: sk.nav.settings, icon: 'settings' },
];

const TAB_PATHS = new Set(tabs.map((t) => t.to));

function SyncIndicator() {
  const online = useOnline();
  const { hasPendingWrites } = useStore();
  if (!online) {
    return (
      <div className={[s.status, s.offline].join(' ')} role="status">
        <Icon name="cloudOff" size={16} />
        {sk.sync.offline}
        {hasPendingWrites && ` · ${sk.sync.pending.toLowerCase()}`}
      </div>
    );
  }
  if (hasPendingWrites) {
    return (
      <div className={[s.status, s.pending].join(' ')} role="status">
        <Icon name="sync" size={16} />
        {sk.sync.pending}
      </div>
    );
  }
  return null;
}

function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Check for a new version every hour while the app is open.
      if (reg) window.setInterval(() => void reg.update().catch(() => undefined), 60 * 60 * 1000);
    },
  });
  if (!needRefresh) return null;
  return (
    <div className={s.update} role="alert">
      <p>{sk.update.available}</p>
      <Button variant="primary" size="small" onClick={() => void updateServiceWorker(true)}>
        {sk.update.reload}
      </Button>
    </div>
  );
}

function WriteErrorToasts() {
  const toast = useToast();
  useEffect(
    () =>
      onWriteError((e) =>
        toast(isPermissionDenied(e) ? sk.sync.permissionDenied : sk.sync.writeFailed, { kind: 'error' }),
      ),
    [toast],
  );
  return null;
}

export function Layout() {
  const { pathname } = useLocation();
  const showNav = TAB_PATHS.has(pathname);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <div className={s.shell}>
      <SyncIndicator />
      <WriteErrorToasts />
      <Outlet />
      {showNav && (
        <nav className={s.nav} aria-label="Hlavná navigácia">
          <div className={s.navInner}>
            {tabs.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end
                className={({ isActive }) => [s.link, isActive && s.active].filter(Boolean).join(' ')}
              >
                <span className={s.pill}>
                  <Icon name={t.icon} size={22} />
                </span>
                {t.label}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
      <UpdatePrompt />
    </div>
  );
}
