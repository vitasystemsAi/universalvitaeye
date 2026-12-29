import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: 'vita-stay.firebaseapp.com',
  projectId: 'vita-stay',
  storageBucket: 'vita-stay.firebasestorage.app',
  messagingSenderId: '924523883762',
  appId: '1:924523883762:web:c07e0a6a193c5ed474346b',
  measurementId: 'G-PTLH6JSX6S',
};

// Without a key, auth is null and sign-up uses only our own email and phone codes.
const app = firebaseConfig.apiKey ? initializeApp(firebaseConfig) : null;
export const auth = app ? getAuth(app) : null;
export default app;
