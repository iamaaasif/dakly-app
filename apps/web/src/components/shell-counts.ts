import { createContext } from 'react';

export const ShellCounts = createContext<Readonly<Record<string, number | undefined>>>({});
