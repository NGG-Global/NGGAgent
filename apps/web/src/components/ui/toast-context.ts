import { createContext, useContext } from 'react';

export interface ToastMessage {
  title: string;
  description?: string;
  tone?: 'success' | 'info' | 'error';
}

export const ToastContext = createContext<((message: ToastMessage) => void) | null>(null);

export function useToast(): (message: ToastMessage) => void {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast must be used inside <ToastProvider>');
  return show;
}
