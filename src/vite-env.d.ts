/// <reference types="vite/client" />
declare module '*.css';

interface ImportMetaEnv {
  readonly VITE_PADDLE_ENV?: 'sandbox' | 'production';
  readonly VITE_PADDLE_CLIENT_TOKEN?: string;
}
