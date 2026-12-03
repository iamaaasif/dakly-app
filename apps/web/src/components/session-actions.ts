'use client';
import { createContext } from 'react';

type SessionActionsValue = {
  onSwitch: (storeId: string) => Promise<void>;
  onSignOut: () => Promise<void>;
};

export const SessionActions = createContext<SessionActionsValue | null>(null);
