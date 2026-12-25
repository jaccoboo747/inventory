import { useRegisterSW } from 'virtual:pwa-register/react';
import { sk } from '../i18n/sk';
import { Button } from '../ui/Button';
import s from './Layout.module.css';

/** Registers the service worker on every screen (incl. sign-in) and offers "Obnoviť". */
export function UpdatePrompt() {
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
