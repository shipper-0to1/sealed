import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Lock,
  Unlock,
  PenLine,
  X,
  Trash2,
  Shield,
  Clock,
  Eye,
  EyeOff,
  Sparkles,
  Archive,
  LogOut,
} from 'lucide-react';
import { format, formatDistanceToNow, isPast, parseISO } from 'date-fns';
import { v4 as uuid } from 'uuid';
import type { Letter, LetterStatus, LockType } from './lib/types';
import * as db from './lib/db';
import { encrypt, decrypt, createSeal, verifySeal } from './lib/crypto';
import {
  estimateInitialWeight,
  decayWeight,
  weightColor,
  weightLabel,
} from './lib/weight';
import './index.css';

type Filter = 'all' | LetterStatus;

function LogoMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <rect x="4" y="8" width="16" height="12" rx="2" stroke="#1a150f" strokeWidth="2" />
      <path d="M8 8V6a4 4 0 0 1 8 0v2" stroke="#1a150f" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="14" r="1.5" fill="#1a150f" />
    </svg>
  );
}

export default function App() {
  const [passphrase, setPassphrase] = useState<string | null>(null);
  const [hasVault, setHasVault] = useState<boolean | null>(null);
  const [letters, setLetters] = useState<Letter[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [toast, setToast] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'compose' | 'detail'>('list');
  const [active, setActive] = useState<Letter | null>(null);
  const [busy, setBusy] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    (async () => {
      const seal = await db.getSeal();
      setHasVault(!!seal);
    })();
  }, []);

  const loadLetters = useCallback(async () => {
    const all = await db.getAllLetters();
    const updated = all.map((l) => {
      if (l.status === 'sealed') {
        const w = decayWeight(l);
        return { ...l, weight: w };
      }
      return l;
    });
    setLetters(updated);
  }, []);

  useEffect(() => {
    if (passphrase) loadLetters();
  }, [passphrase, loadLetters]);

  const filtered = useMemo(() => {
    if (filter === 'all') return letters;
    return letters.filter((l) => l.status === filter);
  }, [letters, filter]);

  const stats = useMemo(() => {
    const sealed = letters.filter((l) => l.status === 'sealed').length;
    const avgWeight =
      letters.length === 0
        ? 0
        : Math.round(letters.reduce((s, l) => s + l.weight, 0) / letters.length);
    return { total: letters.length, sealed, avgWeight };
  }, [letters]);

  async function handleCreateVault(pw: string, hint?: string) {
    setBusy(true);
    try {
      const seal = await createSeal(pw);
      await db.setSeal(seal);
      await db.setMeta({
        letterCount: 0,
        passphraseHint: hint,
        createdAt: new Date().toISOString(),
      });
      setPassphrase(pw);
      setHasVault(true);
      showToast('Vault created. Your passphrase never leaves this device.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUnlock(pw: string) {
    setBusy(true);
    try {
      const seal = await db.getSeal();
      if (!seal) {
        showToast('No vault found.');
        return;
      }
      const ok = await verifySeal(seal, pw);
      if (!ok) {
        showToast('Wrong passphrase.');
        return;
      }
      setPassphrase(pw);
    } finally {
      setBusy(false);
    }
  }

  function handleLock() {
    setPassphrase(null);
    setActive(null);
    setView('list');
  }

  async function saveDraft(data: {
    title: string;
    recipient: string;
    body: string;
    lockType: LockType;
    unlockAt?: string;
    unlockAfterCount?: number;
    id?: string;
  }) {
    if (!passphrase) return;
    const now = new Date().toISOString();
    const existing = data.id ? letters.find((l) => l.id === data.id) : null;

    const letter: Letter = {
      id: data.id || uuid(),
      title: data.title || 'Untitled',
      recipient: data.recipient || 'Nobody',
      body: data.body,
      status: existing?.status === 'sealed' ? 'sealed' : 'draft',
      lockType: data.lockType,
      unlockAt: data.unlockAt,
      unlockAfterCount: data.unlockAfterCount,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      weight: existing?.weight ?? estimateInitialWeight(data.body, data.title),
      tags: existing?.tags || [],
      ciphertext: existing?.ciphertext,
      iv: existing?.iv,
      salt: existing?.salt,
      sealedAt: existing?.sealedAt,
      unlockedAt: existing?.unlockedAt,
      mirrorOf: existing?.mirrorOf,
      isMirror: existing?.isMirror,
    };

    await db.putLetter(letter);
    await loadLetters();
    showToast(data.id ? 'Letter saved.' : 'Draft created.');
    setView('list');
    setActive(null);
  }

  async function sealLetter(letter: Letter) {
    if (!passphrase || !letter.body) return;
    setBusy(true);
    try {
      const { ciphertext, iv, salt } = await encrypt(letter.body, passphrase);
      const sealed: Letter = {
        ...letter,
        body: '',
        ciphertext,
        iv,
        salt,
        status: 'sealed',
        sealedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        weight: estimateInitialWeight(letter.body, letter.title),
      };
      await db.putLetter(sealed);
      await loadLetters();
      showToast('Letter sealed. It is now encrypted.');
      setView('list');
      setActive(null);
    } catch (e) {
      showToast('Failed to seal letter.');
      console.error(e);
    } finally {
      setBusy(false);
    }
  }

  function canUnlock(letter: Letter): { ok: boolean; reason?: string } {
    if (letter.status !== 'sealed') return { ok: true };
    if (letter.lockType === 'none') return { ok: true };
    if (letter.lockType === 'time' && letter.unlockAt) {
      if (isPast(parseISO(letter.unlockAt))) return { ok: true };
      return {
        ok: false,
        reason: `Unlocks ${formatDistanceToNow(parseISO(letter.unlockAt), { addSuffix: true })}`,
      };
    }
    if (letter.lockType === 'count' && letter.unlockAfterCount != null) {
      if (letters.length >= letter.unlockAfterCount) return { ok: true };
      const left = letter.unlockAfterCount - letters.length;
      return {
        ok: false,
        reason: `Write ${left} more letter${left === 1 ? '' : 's'} to unlock`,
      };
    }
    return { ok: true };
  }

  async function unlockLetter(letter: Letter) {
    if (!passphrase || !letter.ciphertext || !letter.iv || !letter.salt) return;
    const check = canUnlock(letter);
    if (!check.ok) {
      showToast(check.reason || 'Still locked.');
      return;
    }
    setBusy(true);
    try {
      const body = await decrypt(
        letter.ciphertext,
        letter.iv,
        letter.salt,
        passphrase
      );
      const unlocked: Letter = {
        ...letter,
        body,
        status: 'unlocked',
        unlockedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        weight: Math.max(5, letter.weight * 0.7),
      };
      await db.putLetter(unlocked);
      await loadLetters();
      setActive(unlocked);
      setView('detail');
      showToast('Letter unlocked.');
    } catch (e) {
      showToast('Could not decrypt. Wrong passphrase?');
      console.error(e);
    } finally {
      setBusy(false);
    }
  }

  async function createMirror(letter: Letter) {
    if (!letter.body) return;
    const now = new Date().toISOString();
    const mirror: Letter = {
      id: uuid(),
      title: `Mirror: ${letter.title}`,
      recipient: 'Myself (as them)',
      body: '',
      status: 'draft',
      lockType: 'none',
      createdAt: now,
      updatedAt: now,
      weight: estimateInitialWeight('', letter.title) * 0.5,
      tags: ['mirror'],
      mirrorOf: letter.id,
      isMirror: true,
    };
    await db.putLetter(mirror);
    await loadLetters();
    setActive(mirror);
    setView('compose');
    showToast('Mirror letter created. Write it as if you received the original.');
  }

  async function deleteLetter(id: string) {
    await db.deleteLetter(id);
    await loadLetters();
    setActive(null);
    setView('list');
    showToast('Letter destroyed.');
  }

  async function archiveLetter(letter: Letter) {
    const archived = {
      ...letter,
      status: 'archived' as LetterStatus,
      updatedAt: new Date().toISOString(),
      weight: Math.max(5, letter.weight * 0.4),
    };
    await db.putLetter(archived);
    await loadLetters();
    setActive(null);
    setView('list');
    showToast('Archived.');
  }

  if (hasVault === null) {
    return (
      <div className="lock-screen">
        <div className="lock-card">
          <div className="logo-mark">
            <LogoMark size={24} />
          </div>
          <p className="tagline">Opening vault…</p>
        </div>
      </div>
    );
  }

  if (!passphrase) {
    return (
      <LockScreen
        isNew={!hasVault}
        busy={busy}
        onCreate={handleCreateVault}
        onUnlock={handleUnlock}
      />
    );
  }

  return (
    <div className="app">
      <header className="header">
        <div className="logo">
          <div className="logo-mark">
            <LogoMark />
          </div>
          <div>
            <h1>Sealed</h1>
            <span>Unsent · Encrypted · Yours</span>
          </div>
        </div>
        <div className="header-actions">
          <button className="btn btn-ghost btn-sm" onClick={handleLock} title="Lock vault">
            <LogOut size={16} /> Lock
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              setActive(null);
              setView('compose');
            }}
          >
            <PenLine size={16} /> Write
          </button>
        </div>
      </header>

      <div className="stats-bar">
        <div className="stat">
          <div className="stat-value">{stats.total}</div>
          <div className="stat-label">Letters</div>
        </div>
        <div className="stat">
          <div className="stat-value">{stats.sealed}</div>
          <div className="stat-label">Sealed</div>
        </div>
        <div className="stat">
          <div className="stat-value">{stats.avgWeight || '—'}</div>
          <div className="stat-label">Avg weight</div>
        </div>
      </div>

      <div className="filters">
        {(['all', 'draft', 'sealed', 'unlocked', 'archived'] as Filter[]).map(
          (f) => (
            <button
              key={f}
              className={`filter-chip ${filter === f ? 'active' : ''}`}
              onClick={() => setFilter(f)}
            >
              {f}
            </button>
          )
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <h2>Nothing here yet</h2>
          <p>
            Write the letter you will never send. Seal it. Let the weight settle.
            Or unlock it when you are ready.
          </p>
          <button
            className="btn btn-primary"
            onClick={() => {
              setActive(null);
              setView('compose');
            }}
          >
            <PenLine size={16} /> Write your first letter
          </button>
        </div>
      ) : (
        <div className="letter-list">
          {filtered.map((l) => {
            const w = l.weight;
            const lockCheck = canUnlock(l);
            return (
              <div
                key={l.id}
                className="letter-card"
                style={{ ['--weight-color' as string]: weightColor(w) }}
                onClick={() => {
                  setActive(l);
                  setView('detail');
                }}
              >
                <div className="letter-card-top">
                  <div className="letter-title">{l.title}</div>
                  <span className={`badge badge-${l.status}`}>{l.status}</span>
                </div>
                <div className="letter-meta">
                  <span>To: {l.recipient}</span>
                  <span>
                    <span
                      className="weight-dot"
                      style={{ background: weightColor(w) }}
                    />
                    {weightLabel(w)} ({Math.round(w)})
                  </span>
                  <span>
                    {formatDistanceToNow(parseISO(l.updatedAt), {
                      addSuffix: true,
                    })}
                  </span>
                  {l.status === 'sealed' && !lockCheck.ok && (
                    <span>
                      <Lock size={12} style={{ verticalAlign: -1 }} />{' '}
                      {lockCheck.reason}
                    </span>
                  )}
                  {l.isMirror && (
                    <span className="badge">
                      <Sparkles size={10} /> Mirror
                    </span>
                  )}
                </div>
                <div className="weight-bar">
                  <div
                    className="weight-bar-fill"
                    style={{
                      width: `${Math.min(100, w)}%`,
                      background: weightColor(w),
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {view === 'compose' && (
        <ComposeModal
          letter={active}
          totalLetters={letters.length}
          onClose={() => {
            setView('list');
            setActive(null);
          }}
          onSave={saveDraft}
          onSeal={async (data) => {
            const now = new Date().toISOString();
            const letter: Letter = {
              id: data.id || uuid(),
              title: data.title || 'Untitled',
              recipient: data.recipient || 'Nobody',
              body: data.body,
              status: 'draft',
              lockType: data.lockType,
              unlockAt: data.unlockAt,
              unlockAfterCount: data.unlockAfterCount,
              createdAt: active?.createdAt || now,
              updatedAt: now,
              weight: estimateInitialWeight(data.body, data.title),
              tags: active?.tags || [],
            };
            await db.putLetter(letter);
            await sealLetter(letter);
          }}
          busy={busy}
        />
      )}

      {view === 'detail' && active && (
        <DetailModal
          letter={active}
          canUnlock={canUnlock(active)}
          busy={busy}
          onClose={() => {
            setView('list');
            setActive(null);
          }}
          onUnlock={() => unlockLetter(active)}
          onEdit={() => setView('compose')}
          onSeal={() => sealLetter(active)}
          onMirror={() => createMirror(active)}
          onArchive={() => archiveLetter(active)}
          onDelete={() => deleteLetter(active.id)}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function LockScreen({
  isNew,
  busy,
  onCreate,
  onUnlock,
}: {
  isNew: boolean;
  busy: boolean;
  onCreate: (pw: string, hint?: string) => void;
  onUnlock: (pw: string) => void;
}) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [hint, setHint] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (isNew) {
      if (pw.length < 8) {
        setError('Use at least 8 characters.');
        return;
      }
      if (pw !== pw2) {
        setError('Passphrases do not match.');
        return;
      }
      onCreate(pw, hint || undefined);
    } else {
      onUnlock(pw);
    }
  }

  return (
    <div className="lock-screen">
      <div className="lock-card">
        <div className="logo-mark">
          <LogoMark size={24} />
        </div>
        <h1>Sealed</h1>
        <p className="tagline">
          {isNew
            ? 'Create a private vault for the letters you never send. Everything is encrypted on this device.'
            : 'Enter your passphrase to open the vault.'}
        </p>
        <form onSubmit={submit}>
          <div className="field">
            <label>Passphrase</label>
            <div style={{ position: 'relative' }}>
              <input
                type={show ? 'text' : 'password'}
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                autoFocus
                autoComplete="current-password"
                placeholder="Your secret passphrase"
              />
              <button
                type="button"
                className="close-btn"
                style={{ position: 'absolute', right: 6, top: 6 }}
                onClick={() => setShow(!show)}
                tabIndex={-1}
              >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          {isNew && (
            <>
              <div className="field">
                <label>Confirm passphrase</label>
                <input
                  type={show ? 'text' : 'password'}
                  value={pw2}
                  onChange={(e) => setPw2(e.target.value)}
                  autoComplete="new-password"
                />
              </div>
              <div className="field">
                <label>Hint (optional, stored unencrypted)</label>
                <input
                  type="text"
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder="Something only you would know"
                />
              </div>
            </>
          )}
          {error && <p className="error-msg">{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            <Shield size={16} />
            {busy ? 'Working…' : isNew ? 'Create vault' : 'Unlock'}
          </button>
        </form>
      </div>
    </div>
  );
}

function ComposeModal({
  letter,
  totalLetters,
  onClose,
  onSave,
  onSeal,
  busy,
}: {
  letter: Letter | null;
  totalLetters: number;
  onClose: () => void;
  onSave: (data: {
    title: string;
    recipient: string;
    body: string;
    lockType: LockType;
    unlockAt?: string;
    unlockAfterCount?: number;
    id?: string;
  }) => void;
  onSeal: (data: {
    title: string;
    recipient: string;
    body: string;
    lockType: LockType;
    unlockAt?: string;
    unlockAfterCount?: number;
    id?: string;
  }) => void;
  busy: boolean;
}) {
  const [title, setTitle] = useState(letter?.title || '');
  const [recipient, setRecipient] = useState(letter?.recipient || '');
  const [body, setBody] = useState(letter?.body || '');
  const [lockType, setLockType] = useState<LockType>(letter?.lockType || 'none');
  const [unlockAt, setUnlockAt] = useState(
    letter?.unlockAt ? letter.unlockAt.slice(0, 16) : ''
  );
  const [unlockAfterCount, setUnlockAfterCount] = useState(
    letter?.unlockAfterCount?.toString() || String(totalLetters + 3)
  );

  const data = {
    title,
    recipient,
    body,
    lockType,
    unlockAt: lockType === 'time' && unlockAt ? new Date(unlockAt).toISOString() : undefined,
    unlockAfterCount:
      lockType === 'count' ? parseInt(unlockAfterCount, 10) || totalLetters + 1 : undefined,
    id: letter?.id,
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            {letter?.isMirror
              ? 'Mirror letter'
              : letter
                ? 'Edit letter'
                : 'New letter'}
          </h2>
          <button className="close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {letter?.isMirror && (
            <p className="hint" style={{ marginBottom: '1rem' }}>
              Write this as if <em>you</em> received the original letter. What
              would you need to hear?
            </p>
          )}
          <div className="field">
            <label>Title</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="A name for this letter"
              autoFocus
            />
          </div>
          <div className="field">
            <label>To</label>
            <input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="Someone, Future Me, Nobody…"
            />
          </div>
          <div className="field">
            <label>Letter</label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write what you cannot say out loud…"
            />
          </div>
          <div className="field">
            <label>Lock type (when sealed)</label>
            <select
              value={lockType}
              onChange={(e) => setLockType(e.target.value as LockType)}
            >
              <option value="none">No lock — unlock anytime</option>
              <option value="time">Time lock — unlock after a date</option>
              <option value="count">
                Growth lock — unlock after writing more letters
              </option>
            </select>
          </div>
          {lockType === 'time' && (
            <div className="field">
              <label>Unlock after</label>
              <input
                type="datetime-local"
                value={unlockAt}
                onChange={(e) => setUnlockAt(e.target.value)}
              />
            </div>
          )}
          {lockType === 'count' && (
            <div className="field">
              <label>Unlock after this many total letters</label>
              <input
                type="number"
                min={totalLetters + 1}
                value={unlockAfterCount}
                onChange={(e) => setUnlockAfterCount(e.target.value)}
              />
              <p className="hint">
                You currently have {totalLetters} letter
                {totalLetters === 1 ? '' : 's'}.
              </p>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-ghost"
            disabled={!body.trim() || busy}
            onClick={() => onSave(data)}
          >
            Save draft
          </button>
          <button
            className="btn btn-primary"
            disabled={!body.trim() || busy}
            onClick={() => onSeal(data)}
          >
            <Lock size={16} /> Seal
          </button>
        </div>
      </div>
    </div>
  );
}

function DetailModal({
  letter,
  canUnlock,
  busy,
  onClose,
  onUnlock,
  onEdit,
  onSeal,
  onMirror,
  onArchive,
  onDelete,
}: {
  letter: Letter;
  canUnlock: { ok: boolean; reason?: string };
  busy: boolean;
  onClose: () => void;
  onUnlock: () => void;
  onEdit: () => void;
  onSeal: () => void;
  onMirror: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const isSealed = letter.status === 'sealed';
  const hasBody = !!letter.body;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{letter.title}</h2>
          <button className="close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="letter-meta" style={{ marginBottom: '1rem' }}>
            <span className={`badge badge-${letter.status}`}>{letter.status}</span>
            <span>To: {letter.recipient}</span>
            <span>
              <span
                className="weight-dot"
                style={{ background: weightColor(letter.weight) }}
              />
              {weightLabel(letter.weight)} ({Math.round(letter.weight)})
            </span>
            {letter.sealedAt && (
              <span>
                Sealed {format(parseISO(letter.sealedAt), 'MMM d, yyyy')}
              </span>
            )}
            {letter.lockType === 'time' && letter.unlockAt && (
              <span>
                <Clock size={12} style={{ verticalAlign: -1 }} />{' '}
                {isPast(parseISO(letter.unlockAt))
                  ? 'Time lock expired'
                  : `Unlocks ${format(parseISO(letter.unlockAt), 'MMM d, yyyy HH:mm')}`}
              </span>
            )}
          </div>

          {isSealed && !hasBody ? (
            <div className="locked-body">
              <Lock size={32} />
              <p>This letter is sealed and encrypted.</p>
              {!canUnlock.ok && <p className="hint">{canUnlock.reason}</p>}
              <button
                className="btn btn-primary"
                style={{ marginTop: '1rem' }}
                disabled={!canUnlock.ok || busy}
                onClick={onUnlock}
              >
                <Unlock size={16} />
                {busy ? 'Decrypting…' : 'Unlock'}
              </button>
            </div>
          ) : (
            <div className="letter-body-view">{letter.body}</div>
          )}

          <div className="weight-bar" style={{ marginTop: '1.25rem' }}>
            <div
              className="weight-bar-fill"
              style={{
                width: `${Math.min(100, letter.weight)}%`,
                background: weightColor(letter.weight),
              }}
            />
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-danger btn-sm" onClick={onDelete}>
            <Trash2 size={14} /> Destroy
          </button>
          {letter.status !== 'archived' && (
            <button className="btn btn-ghost btn-sm" onClick={onArchive}>
              <Archive size={14} /> Archive
            </button>
          )}
          {hasBody && letter.status === 'unlocked' && (
            <button className="btn btn-ghost btn-sm" onClick={onMirror}>
              <Sparkles size={14} /> Mirror
            </button>
          )}
          {letter.status === 'draft' && hasBody && (
            <>
              <button className="btn btn-ghost btn-sm" onClick={onEdit}>
                <PenLine size={14} /> Edit
              </button>
              <button className="btn btn-primary btn-sm" onClick={onSeal} disabled={busy}>
                <Lock size={14} /> Seal
              </button>
            </>
          )}
          {letter.status === 'unlocked' && (
            <button className="btn btn-ghost btn-sm" onClick={onEdit}>
              <PenLine size={14} /> Edit
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
