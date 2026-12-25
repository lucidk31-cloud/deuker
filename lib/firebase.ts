'use client';

import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '@/firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// CRITICAL: Always pass firebaseConfig.firestoreDatabaseId explicitly
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function logOutFirebase() {
  return signOut(auth);
}

let connectionTested = false;

export async function testFirestoreConnection(): Promise<'connected' | 'offline' | 'denied'> {
  if (typeof window === 'undefined') return 'offline';
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return 'connected';
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Firebase configuratiefout: client is offline.');
      return 'offline';
    }
    // Permission denied on test/connection confirms live reachability to Firestore server
    if (msg.toLowerCase().includes('permission')) {
      return 'connected';
    }
    return 'offline';
  }
}

if (typeof window !== 'undefined' && !connectionTested) {
  connectionTested = true;
  void testFirestoreConnection();
}
