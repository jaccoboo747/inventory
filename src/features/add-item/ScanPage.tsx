import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useToday } from '../../app/hooks';
import { useStore } from '../../app/store-context';
import type { NormalizedCode } from '../../domain/ean';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import { Page } from '../../ui/Page';
import { useToast } from '../../ui/toast-context';
import { findProductByCode, findSharedByCode } from '../catalog/catalog';
import { lookupOpenFoodFacts } from '../catalog/openFoodFacts';
import { Scanner } from '../scanner/Scanner';
import { preloadDetector } from '../scanner/zxing';
import { AddItemForm, type ProductSeed } from './AddItemForm';
import s from './AddItem.module.css';

type Step =
  | { kind: 'scanning' }
  | { kind: 'lookup'; code: NormalizedCode }
  | { kind: 'form'; seed: ProductSeed; key: number };

/**
 * Quick mode: scan → local catalog → Open Food Facts → form → "save and scan
 * next" returns to the camera without leaving this screen.
 */
export default function ScanPage() {
  const store = useStore();
  const today = useToday();
  const navigate = useNavigate();
  const toast = useToast();
  const [step, setStep] = useState<Step>({ kind: 'scanning' });
  const [added, setAdded] = useState(0);
  const formKey = useRef(0);
  const lookupAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    preloadDetector();
    return () => lookupAbort.current?.abort();
  }, []);

  const showForm = (seed: ProductSeed) => {
    formKey.current += 1;
    setStep({ kind: 'form', seed, key: formKey.current });
  };

  const onDetected = (code: NormalizedCode) => {
    if (step.kind !== 'scanning') return;
    const known = findProductByCode(code.code, store.productsById, store.products);
    if (known) {
      showForm({ kind: 'existing', product: known });
      return;
    }
    const invalidNotice =
      code.kind === 'gtin' && !code.valid ? { tone: 'warn' as const, text: sk.add.invalidCode } : undefined;
    if (code.kind !== 'gtin' || !code.valid) {
      showForm({ kind: 'new', code: code.code, source: 'manual', notice: invalidNotice });
      return;
    }
    const shared = findSharedByCode(code.code, store.sharedById);
    if (shared) {
      showForm({
        kind: 'new',
        code: code.code,
        name: shared.name,
        brand: shared.brand,
        quantity: shared.defaultQuantity,
        unit: shared.defaultUnit,
        imageUrl: shared.imageUrl,
        categoryName: shared.categoryName,
        source: 'manual',
        notice: {
          tone: 'ok',
          text: sk.add.sharedFound(shared.updatedByEmail === store.ctx.email ? '' : shared.updatedByEmail.split('@')[0] ?? ''),
        },
      });
      return;
    }
    setStep({ kind: 'lookup', code });
    const ac = new AbortController();
    lookupAbort.current = ac;
    void lookupOpenFoodFacts(code.code, { signal: ac.signal }).then((r) => {
      if (ac.signal.aborted) return;
      if (r.status === 'found') {
        showForm({
          kind: 'new',
          code: code.code,
          name: r.name,
          brand: r.brand,
          quantity: r.quantity,
          unit: r.unit,
          imageUrl: r.imageUrl,
          source: 'off',
          notice: { tone: 'ok', text: sk.add.offFound },
        });
      } else {
        const text =
          r.status === 'not_found'
            ? sk.add.offNotFound
            : r.reason === 'offline'
              ? sk.add.offOffline
              : r.reason === 'rate_limited'
                ? sk.add.offRateLimited
                : sk.add.offError;
        showForm({ kind: 'new', code: code.code, source: 'manual', notice: { tone: 'warn', text } });
      }
    });
  };

  const backToScan = () => {
    lookupAbort.current?.abort();
    setStep({ kind: 'scanning' });
  };

  const scanning = step.kind === 'scanning';

  return (
    <Page
      title={sk.scan.title}
      back="/"
      actions={
        <Button variant="soft" size="small" onClick={() => void navigate('/', { replace: true })}>
          {sk.scan.done}
        </Button>
      }
    >
      {/* Kept mounted while the form is open so the camera resumes instantly. */}
      <div className={s.scanWrap} hidden={!scanning} aria-hidden={!scanning}>
        {/* Opening this screen is the user's tap: start the camera right away. */}
        <Scanner onDetected={onDetected} paused={!scanning} autoStart />
        {added > 0 && <p className={s.scanCounter}>{sk.scan.addedCount(added)}</p>}
      </div>

      {step.kind === 'lookup' && (
        <div className={s.lookup} role="status">
          <span className={s.spinner} />
          {sk.add.offLoading}
        </div>
      )}

      {step.kind === 'form' && store.loaded && (
        <div className={s.panel}>
          <AddItemForm
            key={step.key}
            ctx={store.ctx}
            seed={step.seed}
            products={store.products}
            categories={store.categories}
            locations={store.locations}
            today={today}
            quickMode
            onCancel={backToScan}
            onSaved={({ next, packages, productName }) => {
              setAdded((n) => n + packages);
              toast(`${sk.add.saved(packages)}: ${productName}`);
              if (next) backToScan();
              else void navigate('/', { replace: true });
            }}
          />
        </div>
      )}
    </Page>
  );
}
