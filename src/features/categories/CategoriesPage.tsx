import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useStore } from '../../app/store-context';
import { addTaxon, deleteTaxon, renameTaxon, reorderTaxa, type Taxonomy } from '../../data/repo';
import { normalizeText } from '../../domain/search';
import type { NamedOrdered } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { Button, IconButton } from '../../ui/Button';
import { Segmented, Select, TextInput } from '../../ui/Form';
import { Card, Page, Section, pageStyles } from '../../ui/Page';
import { ConfirmSheet, Sheet } from '../../ui/Sheet';
import { useToast } from '../../ui/toast-context';
import s from './Categories.module.css';

export function CategoriesPage() {
  const store = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const [kind, setKind] = useState<Taxonomy>('categories');
  const [newName, setNewName] = useState('');
  const [addErr, setAddErr] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<NamedOrdered | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameErr, setRenameErr] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<NamedOrdered | null>(null);
  const [replacement, setReplacement] = useState('');

  const list = kind === 'categories' ? store.categories : store.locations;

  /** Active items per category/location, and how many records reference it. */
  const usage = useMemo(() => {
    const items = new Map<string, number>();
    const refs = new Map<string, number>();
    const bump = (m: Map<string, number>, k: string | undefined) => k && m.set(k, (m.get(k) ?? 0) + 1);
    for (const it of store.items) {
      const key = kind === 'categories' ? store.productsById.get(it.productId)?.categoryId : it.locationId;
      bump(items, key);
      if (kind === 'locations') bump(refs, it.locationId);
    }
    for (const p of store.products) bump(refs, kind === 'categories' ? p.categoryId : p.defaultLocationId);
    return { items, refs };
  }, [store.items, store.products, store.productsById, kind]);

  const isDuplicate = (name: string, exceptId?: string) =>
    list.some((t) => t.id !== exceptId && normalizeText(t.name) === normalizeText(name));

  const add = (e: FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    if (isDuplicate(name)) {
      setAddErr(sk.categories.duplicate);
      return;
    }
    addTaxon(store.ctx, kind, name, (list[list.length - 1]?.order ?? -1) + 1);
    setNewName('');
    setAddErr(null);
  };

  const move = (index: number, dir: -1 | 1) => {
    const next = [...list];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(index + dir, 0, moved);
    reorderTaxa(store.ctx, kind, next);
  };

  const startDelete = (t: NamedOrdered) => {
    if (list.length <= 1) {
      toast(sk.categories.lastOne, { kind: 'error' });
      return;
    }
    setReplacement(list.find((x) => x.id !== t.id)?.id ?? '');
    setDeleting(t);
  };

  const confirmDelete = () => {
    if (!deleting) return;
    const used = (usage.refs.get(deleting.id) ?? 0) > 0;
    deleteTaxon(store.ctx, kind, deleting.id, used ? replacement : null).catch((e: unknown) => {
      console.error(e);
      toast(sk.sync.writeFailed, { kind: 'error' });
    });
    setDeleting(null);
  };

  const deletingUses = deleting ? (usage.refs.get(deleting.id) ?? 0) : 0;

  return (
    <Page title={sk.categories.title}>
      <div style={{ marginTop: 'var(--space-2)' }}>
        <Segmented<Taxonomy>
          label={sk.categories.title}
          value={kind}
          onChange={(k) => {
            setKind(k);
            setAddErr(null);
          }}
          options={[
            { value: 'categories', label: sk.categories.categories },
            { value: 'locations', label: sk.categories.locations },
          ]}
        />
      </div>

      <Section>
        <Card>
          <ul className={pageStyles.list}>
            {list.map((t, i) => {
              const n = usage.items.get(t.id) ?? 0;
              return (
                <li key={t.id} className={s.row}>
                  <button
                    type="button"
                    className={s.name}
                    onClick={() =>
                      void navigate(kind === 'categories' ? `/?cat=${encodeURIComponent(t.id)}` : `/?loc=${encodeURIComponent(t.id)}`)
                    }
                  >
                    {t.name}
                  </button>
                  <span className={[s.count, n > 0 && s.countActive].filter(Boolean).join(' ')} aria-label={`${n} položiek`}>
                    {n}
                  </span>
                  <span className={s.order}>
                    <IconButton icon="chevronUp" label={sk.common.moveUp} disabled={i === 0} onClick={() => move(i, -1)} />
                    <IconButton
                      icon="chevronDown"
                      label={sk.common.moveDown}
                      disabled={i === list.length - 1}
                      onClick={() => move(i, 1)}
                    />
                  </span>
                  <IconButton
                    icon="edit"
                    label={`${sk.common.rename} ${t.name}`}
                    onClick={() => {
                      setRenaming(t);
                      setRenameValue(t.name);
                      setRenameErr(null);
                    }}
                  />
                  <IconButton icon="trash" label={`${sk.common.delete} ${t.name}`} onClick={() => startDelete(t)} />
                </li>
              );
            })}
          </ul>
        </Card>
        <form className={s.add} onSubmit={add}>
          <label className="visually-hidden" htmlFor="new-taxon">
            {kind === 'categories' ? sk.categories.newCategory : sk.categories.newLocation}
          </label>
          <input
            id="new-taxon"
            value={newName}
            maxLength={60}
            placeholder={kind === 'categories' ? sk.categories.newCategory : sk.categories.newLocation}
            onChange={(e) => {
              setNewName(e.target.value);
              setAddErr(null);
            }}
          />
          <Button type="submit" variant="primary" icon="plus" disabled={!newName.trim()}>
            {sk.common.add}
          </Button>
        </form>
        {addErr && (
          <p className={s.err} role="alert">
            {addErr}
          </p>
        )}
      </Section>

      <Sheet open={renaming !== null} onClose={() => setRenaming(null)} title={sk.common.rename}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const name = renameValue.trim();
            if (!renaming || !name) return;
            if (isDuplicate(name, renaming.id)) {
              setRenameErr(sk.categories.duplicate);
              return;
            }
            renameTaxon(store.ctx, kind, renaming.id, name);
            setRenaming(null);
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', paddingTop: 'var(--space-2)' }}
        >
          <TextInput
            label={sk.categories.namePlaceholder}
            value={renameValue}
            maxLength={60}
            autoFocus
            error={renameErr}
            onChange={(e) => setRenameValue(e.target.value)}
          />
          <Button type="submit" variant="primary" size="large" block disabled={!renameValue.trim()}>
            {sk.common.save}
          </Button>
        </form>
      </Sheet>

      <ConfirmSheet
        open={deleting !== null}
        title={deleting ? sk.categories.deleteTitle(deleting.name) : ''}
        text={deletingUses > 0 ? sk.categories.deleteUsed(deletingUses) : sk.categories.deleteUnused}
        confirmLabel={sk.common.delete}
        onConfirm={confirmDelete}
        onClose={() => setDeleting(null)}
      >
        {deletingUses > 0 && deleting && (
          <Select
            label={sk.categories.replacement}
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            options={list.filter((x) => x.id !== deleting.id).map((x) => ({ value: x.id, label: x.name }))}
          />
        )}
      </ConfirmSheet>
    </Page>
  );
}
