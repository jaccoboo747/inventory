import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useToday } from '../../app/hooks';
import { useStore } from '../../app/store-context';
import { consumeItem, discardItem, undo } from '../../data/repo';
import type { NormalizedCode } from '../../domain/ean';
import { formatQuantity } from '../../domain/quantity';
import type { Item, Product } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import { Segmented } from '../../ui/Form';
import { EmptyState, Page } from '../../ui/Page';
import { useToast } from '../../ui/toast-context';
import { editAction } from './editAction';
import { findProductByCode, findSharedByCode } from '../catalog/catalog';
import { lookupOpenFoodFacts } from '../catalog/openFoodFacts';
import { suggestCategory } from '../../domain/categorize';
import { ConsumeScanPanel } from '../inventory/ConsumeScanPanel';
import { Scanner } from '../scanner/Scanner';
import { preloadDetector } from '../scanner/zxing';
import { AddItemForm, type ProductSeed } from './AddItemForm';
import s from './AddItem.module.css';

type Step =
  | { kind: 'scanning' }
  | { kind: 'lookup'; code: NormalizedCode }
  | { kind: 'form'; seed: ProductSeed; key: number }
  | { kind: 'consume'; product: Product; key: number }
  | { kind: 'notHome'; code: NormalizedCode };

type Mode = 'add' | 'consume';

/**
 * Quick mode: scan → local catalog → Open Food Facts → form → "save and scan
 * next" returns to the camera without leaving this screen.
 * Consume mode (?mode=consume): scan → the product's packages at home (FEFO
 * first) → how much was used → back to the camera.
 */
export default function ScanPage() {
  const store = useStore();
  const today = useToday();
  const navigate = useNavigate();
  const toast = useToast();
  const [step, setStep] = useState<Step>({ kind: 'scanning' });
  const [added, setAdded] = useState(0);
  const [consumed, setConsumed] = useState(0);
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get('mode') === 'consume' ? 'consume' : 'add';
  const setMode = (m: Mode) => setParams(m === 'consume' ? { mode: 'consume' } : {}, { replace: true });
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
    if (mode === 'consume') {
      const product = findProductByCode(code.code, store.productsById, store.products);
      if (product && store.items.some((i) => i.productId === product.id)) {
        formKey.current += 1;
        setStep({ kind: 'consume', product, key: formKey.current });
      } else {
        setStep({ kind: 'notHome', code });
      }
      return;
    }
    startAdd(code);
  };

  const startAdd = (code: NormalizedCode) => {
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
          categoryName: suggestCategory({ tags: r.categoryTags, name: r.name }),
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

  const doConsume = (product: Product, item: Item, amount: number) => {
    const token = consumeItem(store.ctx, item, amount, product.name);
    if (token) {
      setConsumed((n) => n + 1);
      toast(`${sk.detail.consumed(formatQuantity(token.amount, item.unit))}: ${product.name}`, {
        action: { label: sk.common.undo, onClick: () => undo(store.ctx, token) },
      });
    }
    backToScan();
  };

  const doDiscard = (product: Product, item: Item) => {
    const token = discardItem(store.ctx, item, product.name);
    toast(`${sk.detail.discarded}: ${product.name}`, {
      action: { label: sk.common.undo, onClick: () => undo(store.ctx, token) },
    });
    backToScan();
  };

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
        <Segmented<Mode>
          label={sk.scan.mode}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'add', label: sk.scan.modeAdd },
            { value: 'consume', label: sk.scan.modeConsume },
          ]}
        />
        {/* Opening this screen is the user's tap: start the camera right away. */}
        <Scanner onDetected={onDetected} paused={!scanning} autoStart />
        {added > 0 && <p className={s.scanCounter}>{sk.scan.addedCount(added)}</p>}
        {consumed > 0 && <p className={s.scanCounter}>{sk.scan.consumedCount(consumed)}</p>}
      </div>

      {step.kind === 'consume' && (
        <div className={s.panel}>
          <ConsumeScanPanel
            key={step.key}
            product={step.product}
            items={store.items.filter((i) => i.productId === step.product.id)}
            locationsById={store.locationsById}
            today={today}
            onConsume={(item, amount) => doConsume(step.product, item, amount)}
            onDiscard={(item) => doDiscard(step.product, item)}
            onCancel={backToScan}
          />
        </div>
      )}

      {step.kind === 'notHome' && (
        <div className={s.panel}>
          <EmptyState icon="info" title={sk.scan.notHomeTitle}>
            <p>{sk.scan.notHomeText}</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Button variant="primary" icon="scan" onClick={backToScan}>
                {sk.scan.scanNext}
              </Button>
              <Button
                variant="secondary"
                icon="plus"
                onClick={() => {
                  const code = step.code;
                  setMode('add');
                  startAdd(code);
                }}
              >
                {sk.scan.addInstead}
              </Button>
            </div>
          </EmptyState>
        </div>
      )}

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
            onSaved={({ next, packages, productName, itemId }) => {
              setAdded((n) => n + packages);
              toast(`${sk.add.saved(packages)}: ${productName}`, editAction(navigate, itemId));
              if (next) backToScan();
              else void navigate('/', { replace: true });
            }}
          />
        </div>
      )}
    </Page>
  );
}
