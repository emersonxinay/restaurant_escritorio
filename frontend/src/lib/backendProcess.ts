import type { Child } from '@tauri-apps/plugin-shell';

let backendChild: Child | null = null;

export const setBackendChild = (child: Child) => {
  backendChild = child;
};

export const stopBackend = async () => {
  try {
    await backendChild?.kill();
  } catch (e) {
    console.error('Failed to stop backend sidecar:', e);
  }
  backendChild = null;
};
