/**
 * Compila la web para la app Android (sin servidor, datos en el dispositivo) y la copia al
 * proyecto Android (client/android). Después: `cd client/android && ./gradlew assembleRelease`.
 * Requiere Node 24 (lo pide Capacitor). El workflow «App Android (TV)» lo hace todo solo.
 */
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client');
const env = { ...process.env, VITE_STORAGE: 'local', VITE_BASE: '/', VITE_PLATFORM: 'android' };
execSync('npx vite build', { cwd: client, stdio: 'inherit', env });
execSync('npx cap sync android', { cwd: client, stdio: 'inherit', env });
