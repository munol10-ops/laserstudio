// Die Tests lesen die Schriftdateien direkt von der Platte. Um dafür nicht eigens
// @types/node als weitere Abhängigkeit aufzunehmen, sind hier nur die zwei benutzten
// Funktionen deklariert.
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array;
  export function existsSync(path: string): boolean;
}
