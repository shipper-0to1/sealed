export type LetterStatus = 'draft' | 'sealed' | 'unlocked' | 'archived';

export type LockType = 'time' | 'count' | 'none';

export interface Letter {
  id: string;
  title: string;
  recipient: string;
  body: string;
  ciphertext?: string;
  iv?: string;
  salt?: string;
  status: LetterStatus;
  lockType: LockType;
  unlockAt?: string;
  unlockAfterCount?: number;
  createdAt: string;
  updatedAt: string;
  sealedAt?: string;
  unlockedAt?: string;
  weight: number;
  tags: string[];
  mirrorOf?: string;
  isMirror?: boolean;
}

export interface AppMeta {
  letterCount: number;
  passphraseHint?: string;
  createdAt: string;
}

export interface VaultState {
  letters: Letter[];
  meta: AppMeta;
  unlocked: boolean;
}
