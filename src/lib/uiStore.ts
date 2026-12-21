"use client";
import { create } from "zustand";

export type ToastTone = "success" | "error" | "info";
export type Toast = { id: string; message: string; tone: ToastTone };

type UIState = {
  toasts: Toast[];
  reduceMotionHint: boolean;
  pushToast: (message: string, tone?: ToastTone) => void;
  dismissToast: (id: string) => void;
};

export const useUIStore = create<UIState>((set) => ({
  toasts: [],
  reduceMotionHint: false,
  pushToast: (message, tone = "info") =>
    set((state) => ({
      toasts: [...state.toasts.slice(-3), { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, message, tone }],
    })),
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

export function useToast() {
  const pushToast = useUIStore((s) => s.pushToast);
  return {
    success: (message: string) => pushToast(message, "success"),
    error: (message: string) => pushToast(message, "error"),
    info: (message: string) => pushToast(message, "info"),
  };
}
