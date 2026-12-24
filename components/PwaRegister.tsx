'use client';
import { useEffect } from 'react';

export default function PwaRegister() {
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
        .catch(error => console.error('PWA Service Worker registration failed:', error));
    }
  }, []);
  return null;
}
