'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { refreshSessionOutcome, SESSION_EXPIRED_EVENT } from './api';

type ConnState = 'connecting' | 'connected' | 'disconnected';

interface SocketState {
  socket: Socket | null;
  state: ConnState;
}

const SocketContext = createContext<SocketState>({ socket: null, state: 'disconnected' });

/**
 * Where the live socket connects.
 * Production serves the socket on the same host as the page (the edge proxy).
 * Local dev serves the API on port 5000 of whatever host opened the page, so a
 * phone on Wi-Fi reaches this computer instead of its own localhost.
 */
export function socketUrl(): string {
  if (process.env.NODE_ENV === 'production') return window.location.origin;
  const url = new URL(window.location.href);
  const configured = process.env.NEXT_PUBLIC_SOCKET_URL;
  let port = '5000';
  if (configured) {
    try {
      port = new URL(configured).port || port;
    } catch {
      /* keep the default API port */
    }
  }
  url.port = port;
  url.pathname = '';
  url.search = '';
  url.hash = '';
  return url.origin;
}

/**
 * Cookie-authenticated Socket.IO connection. The access token expires every few minutes; when the
 * server ends the session the client refreshes it over HTTP and reconnects.
 */
export function SocketProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [state, setState] = useState<ConnState>('disconnected');
  const refreshing = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    const s = io(socketUrl(), {
      withCredentials: true,
      autoConnect: false,
      transports: ['websocket', 'polling'],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10_000,
    });
    // Strict mode runs this effect twice. Connecting immediately closes the first
    // handshake and Chrome reports "WebSocket is closed before the connection is established".
    const connectTimer = window.setTimeout(() => {
      s.connect();
      setSocket(s);
      setState('connecting');
    }, 0);

    let retryTimer: number | undefined;
    async function reauth() {
      if (refreshing.current) return;
      refreshing.current = true;
      try {
        const outcome = await refreshSessionOutcome();
        if (outcome === 'refreshed') s.connect();
        else if (outcome === 'unavailable') {
          window.clearTimeout(retryTimer);
          retryTimer = window.setTimeout(() => void reauth(), 5000);
        } else window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      } finally {
        refreshing.current = false;
      }
    }

    s.on('connect', () => setState('connected'));
    s.on('disconnect', (reason) => {
      setState('disconnected');
      if (reason === 'io server disconnect') void reauth();
    });
    s.on('connect_error', (err) => {
      setState('disconnected');
      if (err.message === 'UNAUTHENTICATED') void reauth();
    });
    s.io.on('reconnect_attempt', () => setState('connecting'));

    return () => {
      window.clearTimeout(connectTimer);
      window.clearTimeout(retryTimer);
      s.removeAllListeners();
      s.disconnect();
      setSocket(null);
    };
  }, [enabled]);

  return <SocketContext.Provider value={{ socket, state }}>{children}</SocketContext.Provider>;
}

export function useSocket(): SocketState {
  return useContext(SocketContext);
}

/** Subscribe to a server event for the lifetime of the component. */
export function useSocketEvent<T>(event: string, handler: (payload: T) => void) {
  const { socket } = useSocket();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!socket) return;
    const fn = (p: T) => ref.current(p);
    socket.on(event, fn);
    return () => {
      socket.off(event, fn);
    };
  }, [socket, event]);
}
