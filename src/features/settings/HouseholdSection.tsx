import { useEffect, useState, type FormEvent } from 'react';
import { useSession, useReadySession } from '../../app/session-context';
import { addMember, removeMember, subscribeMyHouseholds, switchHousehold, type HouseholdInfo } from '../../data/repo';
import { isValidEmail, MAX_MEMBERS, normalizeEmail } from '../../domain/email';
import { sk } from '../../i18n/sk';
import { Button, IconButton } from '../../ui/Button';
import { TextInput } from '../../ui/Form';
import { Icon } from '../../ui/Icon';
import { Card, Section } from '../../ui/Page';
import { useToast } from '../../ui/toast-context';
import s from './Settings.module.css';

/** Opens the system share sheet (or the mail app) with an invitation text. */
function sendInvitation(household: string, email: string): void {
  const text = sk.household.inviteText(household, email, window.location.origin);
  if (typeof navigator.share === 'function') {
    // Dismissing the sheet rejects with AbortError: nothing to do.
    navigator.share({ title: sk.household.inviteTitle, text }).catch(() => undefined);
    return;
  }
  const subject = encodeURIComponent(sk.household.inviteTitle);
  window.location.href = `mailto:${encodeURIComponent(email)}?subject=${subject}&body=${encodeURIComponent(text)}`;
}

export function HouseholdSection() {
  const session = useReadySession();
  const { retry } = useSession();
  const toast = useToast();
  const { user, hid } = session;

  const [households, setHouseholds] = useState<HouseholdInfo[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);

  useEffect(
    () =>
      subscribeMyHouseholds(
        user.email,
        (rows) => {
          setHouseholds(rows);
          setLoadFailed(false);
        },
        () => setLoadFailed(true),
      ),
    [user.email],
  );

  const active = households?.find((h) => h.id === hid);
  const isOwner = active?.ownerId === user.uid;
  const label = (h: HouseholdInfo) =>
    h.ownerId === user.uid ? `${h.name} (${sk.household.own})` : `${h.name} · ${h.memberEmails[0] ?? ''}`;

  const others = (households ?? [])
    .filter((h) => h.id !== hid)
    .sort((a, b) => Number(b.ownerId === user.uid) - Number(a.ownerId === user.uid));

  const doSwitch = (h: HouseholdInfo) => {
    setSwitching(h.id);
    switchHousehold(user.uid, h.id)
      .then(() => {
        toast(sk.household.switched(h.name));
        retry();
      })
      .catch(() => {
        setSwitching(null);
        toast(sk.household.switchFailed, { kind: 'error' });
      });
  };

  const invite = (e: FormEvent) => {
    e.preventDefault();
    if (!active) return;
    const addr = normalizeEmail(email);
    if (!isValidEmail(addr)) return setError(sk.household.invalidEmail);
    if (active.memberEmails.includes(addr)) return setError(sk.household.alreadyMember);
    if (active.memberEmails.length >= MAX_MEMBERS) return setError(sk.household.tooMany(MAX_MEMBERS));
    setError(null);
    setEmail('');
    addMember(active.id, addr);
    toast(sk.household.invited(addr));
    sendInvitation(active.name, addr);
  };

  const remove = (addr: string) => {
    if (!active) return;
    removeMember(active.id, addr);
    toast(sk.household.removed(addr), {
      action: { label: sk.common.undo, onClick: () => addMember(active.id, addr) },
    });
  };

  return (
    <>
      <Section title={sk.household.title}>
        <Card>
          <div className={s.row}>
            <Icon name="box" />
            <div className={s.grow}>
              <p className={s.title}>{active ? label(active) : session.householdName}</p>
              <p className={s.sub}>
                {sk.household.active}
                {active && ` · ${sk.household.members(active.memberEmails.length)}`}
              </p>
            </div>
          </div>
          {others.map((h) => (
            <div className={s.row} key={h.id}>
              <Icon name="box" />
              <div className={s.grow}>
                <p className={s.title}>{label(h)}</p>
                <p className={s.sub}>{sk.household.members(h.memberEmails.length)}</p>
              </div>
              <Button size="small" disabled={switching !== null} onClick={() => doSwitch(h)}>
                {sk.household.switchTo}
              </Button>
            </div>
          ))}
          {loadFailed && (
            <div className={s.row}>
              <p className={s.sub}>{sk.household.loadFailed}</p>
            </div>
          )}
        </Card>
      </Section>

      {active && (
        <Section title={sk.household.membersTitle}>
          <Card>
            {active.memberEmails.map((addr) => {
              // The creator's e-mail is first; the rules never let the owner remove it.
              const owner = addr === active.memberEmails[0];
              const me = addr === user.email;
              return (
                <div className={s.row} key={addr}>
                  <Icon name="user" />
                  <div className={s.grow}>
                    <p className={s.title}>{addr}</p>
                    {(owner || me) && (
                      <p className={s.sub}>{[owner && sk.household.owner, me && sk.household.you].filter(Boolean).join(' · ')}</p>
                    )}
                  </div>
                  {isOwner && !me && (
                    <>
                      <IconButton icon="share" label={`${sk.household.resend}: ${addr}`} onClick={() => sendInvitation(active.name, addr)} />
                      <IconButton icon="trash" label={`${sk.household.remove}: ${addr}`} onClick={() => remove(addr)} />
                    </>
                  )}
                </div>
              );
            })}
            {isOwner ? (
              <form className={s.inviteForm} onSubmit={invite} noValidate>
                <TextInput
                  label={sk.household.inviteLabel}
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  autoCapitalize="none"
                  placeholder={sk.household.invitePlaceholder}
                  value={email}
                  error={error}
                  hint={error ? undefined : sk.household.inviteHelp}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                />
                <Button type="submit" variant="primary" icon="plus" block>
                  {sk.household.invite}
                </Button>
              </form>
            ) : (
              <div className={s.row}>
                <p className={s.sub}>{sk.household.ownerOnly}</p>
              </div>
            )}
          </Card>
        </Section>
      )}
    </>
  );
}
