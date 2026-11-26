import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth, Auth } from 'firebase-admin/auth';

function resolveFirebaseProjectId(): string | undefined {
  if (process.env.FIREBASE_PROJECT_ID) {
    return process.env.FIREBASE_PROJECT_ID;
  }
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      if (typeof parsed?.projectId === 'string' && parsed.projectId.trim()) {
        return parsed.projectId.trim();
      }
    } catch {
      // Ignore malformed optional config file
    }
  }
  return undefined;
}

const projectId = resolveFirebaseProjectId();
let adminAuthInstance: Auth | null = null;

if (projectId) {
  if (!getApps().length) {
    initializeApp({ projectId });
  }
  adminAuthInstance = getAuth();
}

export const adminAuth: Auth | null = adminAuthInstance;
