import { applicationDefault, cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { config } from '../config';

/** Initialises the Firebase Admin SDK from GOOGLE_APPLICATION_CREDENTIALS or FIREBASE_SERVICE_ACCOUNT_JSON. */
export function getAdmin(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  const credential = config.firebase.serviceAccountJson ? cert(JSON.parse(config.firebase.serviceAccountJson)) : applicationDefault();
  return initializeApp({ credential, projectId: config.firebase.projectId, storageBucket: config.firebase.storageBucket });
}
