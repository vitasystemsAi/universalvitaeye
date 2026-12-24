import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: 'AIzaSyBWA6A6oWto5B7FYYLhTmolxwUSsB1SCDw',
  authDomain: 'vita-stay.firebaseapp.com',
  projectId: 'vita-stay',
  storageBucket: 'vita-stay.firebasestorage.app',
  messagingSenderId: '924523883762',
  appId: '1:924523883762:web:c07e0a6a193c5ed474346b',
  measurementId: 'G-PTLH6JSX6S',
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export default app;
